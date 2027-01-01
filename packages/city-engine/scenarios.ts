import { distanceMetres } from "../world-sdk/coordinates.ts";
import type { Point } from "../world-sdk/places.ts";
import type { Network, Profile, Trip } from "./network.ts";

export type Service = {
  name: string;
  seats: number;
  interval: number;
  managedInterval: number;
  boarding: number;
  bayBoarding: number;
};
export type Staffing = {
  doctors: number;
  nurses: number;
  hours: number;
  plannedDoctors: number;
  plannedNurses: number;
};
export type Scenario = {
  service?: Service;
  staffing?: Staffing;
  experience: "distance" | "transport" | "school" | "parks" | "health";
  from: Point;
  to: Point;
  departure: number;
  localLimit: number;
  children: number;
  seats: number;
};
export type Comparison = {
  baseline: Trip | null;
  alternative: Trip | null;
  labels: [string, string];
  assumption: string;
  dashboard?: { id: string; label: string; before: number; after: number }[];
  onTime?: [number, number];
};
export type Experience = (
  network: Network,
  input: Scenario,
  drive: Profile,
) => Comparison;
function delayed(trip: Trip | null, waitMinutes: number) {
  return (
    trip && {
      ...trip,
      waitMinutes,
      minutes: trip.minutes + waitMinutes,
      elapsed: trip.elapsed.map((t) => t + waitMinutes),
    }
  );
}

export const experiences: Record<Scenario["experience"], Experience> = {
  distance(n, s, drive) {
    return {
      baseline: n.route(s.from, s.to, drive),
      alternative: n.route(s.from, s.to, { ...drive, mode: "walk" }),
      labels: ["Drive", "Walk"],
      assumption: "Fastest paths by mode. Driving includes a walk at each end.",
    };
  },
  transport(n, s, drive) {
    const cap = Math.min(drive.localKph, s.localLimit);
    return {
      baseline: n.route(s.from, s.to, drive),
      alternative: n.route(s.from, s.to, { ...drive, localKph: cap }),
      labels: ["Baseline", "Speed limit"],
      assumption:
        "Assumes all drivers follow the local road limit. Main roads keep their speed. Each trip can reroute.",
    };
  },
  parks(n, s, drive) {
    const v = s.service;
    if (
      !v ||
      typeof v.name !== "string" ||
      !v.name.trim() ||
      ![v.interval, v.managedInterval, v.seats].every(
        (x) => Number.isInteger(x) && x >= 1 && x <= 180,
      ) ||
      ![v.boarding, v.bayBoarding].every(
        (x) => Number.isFinite(x) && x >= 0 && x <= 60,
      )
    )
      throw Error("Invalid service settings");
    const trip = n.route(s.from, s.to, drive);
    const before = v.interval / 2 + v.boarding,
      after = v.managedInterval / 2 + v.bayBoarding;
    return {
      baseline: delayed(trip, before),
      alternative: delayed(trip, after),
      labels: ["Roadside", "Managed"],
      assumption:
        "Example service. Wait is half the departure interval plus boarding. All managed boarding moves off street. Same driving route, no congestion feedback.",
      dashboard: [
        { id: "wait", label: "Wait + boarding (min)", before, after },
        {
          id: "seats",
          label: "Seats / hour",
          before: (60 * v.seats) / v.interval,
          after: (60 * v.seats) / v.managedInterval,
        },
        {
          id: "kerb",
          label: "Kerb vehicle-min / hour",
          before: (60 * v.boarding) / v.interval,
          after: 0,
        },
      ],
    };
  },
  health(n, s, drive) {
    const v = s.staffing;
    if (
      !v ||
      ![v.doctors, v.nurses, v.plannedDoctors, v.plannedNurses].every(
        (x) => Number.isInteger(x) && x >= 0 && x <= 10000,
      ) ||
      !Number.isInteger(v.hours) ||
      v.hours < 1 ||
      v.hours > 24
    )
      throw Error("Invalid staffing settings");
    return {
      baseline: n.route(s.from, s.to, drive),
      alternative: n.route(s.from, s.to, { ...drive, mode: "walk" }),
      labels: ["Drive", "Walk"],
      assumption:
        "Illustrative staffing only. Staff-hours equal people times shift length. Facility entrances, services and availability are unverified.",
      dashboard: [
        {
          id: "doctors",
          label: "Doctors",
          before: v.doctors,
          after: v.plannedDoctors,
        },
        {
          id: "nurses",
          label: "Nurses",
          before: v.nurses,
          after: v.plannedNurses,
        },
        {
          id: "hours",
          label: "Staff-hours / shift",
          before: (v.doctors + v.nurses) * v.hours,
          after: (v.plannedDoctors + v.plannedNurses) * v.hours,
        },
      ],
    };
  },
  school(n, s, drive) {
    const baseline = n.route(s.from, s.to, { ...drive, mode: "walk" });
    const bus = n.route(s.from, s.to, drive);
    const alternative = delayed(bus, 5);
    const result: Comparison = {
      baseline,
      alternative,
      labels: ["Walk", "Shuttle"],
      assumption:
        "One hypothetical group leaves together for an 08:00 bell. One shuttle adds 5 min for boarding. Children without seats walk.",
    };
    if (baseline && alternative) {
      const seats = Math.min(s.children, s.seats);
      const walking = s.departure + baseline.minutes <= 480;
      const riding = s.departure + alternative.minutes <= 480;
      result.onTime = [
        walking ? s.children : 0,
        (riding ? seats : 0) + (walking ? s.children - seats : 0),
      ];
    }
    return result;
  },
};
export function simulate(network: Network, input: Scenario) {
  if (
    !input ||
    !Object.hasOwn(experiences, input.experience) ||
    ![input.from?.lat, input.from?.lng, input.to?.lat, input.to?.lng].every(
      Number.isFinite,
    )
  )
    throw Error("Invalid scenario or coordinates");
  const { departure, localLimit, children, seats } = input;
  if (
    ![departure, localLimit, children, seats].every(Number.isInteger) ||
    departure < 0 ||
    departure >= 1440 ||
    localLimit <= 0 ||
    children <= 0 ||
    seats < 0
  )
    throw Error("Invalid scenario settings");
  const peak =
    (departure >= 420 && departure < 540) ||
    (departure >= 960 && departure < 1140);
  const drive: Profile = {
    mode: "drive",
    localKph: peak ? 20 : 30,
    majorKph: peak ? 30 : 45,
    walkKph: 4,
  };
  return {
    input,
    snapshot: network.snapshot,
    directMetres: distanceMetres(input.from, input.to),
    drive,
    peak,
    ...experiences[input.experience](network, input, drive),
  };
}
