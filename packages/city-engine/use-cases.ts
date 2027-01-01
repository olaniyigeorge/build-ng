import type { Point } from "../world-sdk/places.ts";
import type { Scenario, Service, Staffing } from "./scenarios.ts";

export type PlaceEntry = {
  name: string;
  kind: string;
  lat: number;
  lng: number;
  osm?: string;
};

export type CaptionCue = {
  at: number;
  text: string;
};

export type ExperienceDefinition = {
  title: string;
  description: string;
  origin?: string;
  destination?: string;
  services?: (Service & { description?: string })[];
  staffing?: Staffing;
  script: CaptionCue[];
};

export type UseCaseDescriptor = {
  id: string;
  name: string;
  region: string;
  description: string;
  defaultOrigin: string;
  defaultDestination: string;
  places: PlaceEntry[];
  experiences: Record<Scenario["experience"], ExperienceDefinition>;
};

export function createUseCaseRegistry(initial: UseCaseDescriptor[] = []) {
  const map = new Map<string, UseCaseDescriptor>();
  for (const uc of initial) map.set(uc.id, uc);
  return {
    register(uc: UseCaseDescriptor) {
      map.set(uc.id, uc);
    },
    get(id: string) {
      return map.get(id);
    },
    list() {
      return [...map.values()].map((uc) => ({
        id: uc.id,
        name: uc.name,
        region: uc.region,
        description: uc.description,
        placeCount: uc.places.length,
        experiences: Object.entries(uc.experiences).map(([key, def]) => ({
          id: key,
          title: def.title,
          description: def.description,
        })),
      }));
    },
    searchPlaces(
      useCaseId: string,
      query: string,
      filter?: "all" | "station" | "school" | "hospital",
      limit = 12,
    ): PlaceEntry[] {
      const uc = map.get(useCaseId);
      if (!uc) return [];
      const q = query.trim().toLowerCase();
      const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
      const matchesFilter = (p: PlaceEntry) => {
        if (!filter || filter === "all") return true;
        if (filter === "station")
          return p.kind === "bus station" || /garage|motor park/i.test(p.name);
        if (filter === "hospital")
          return (
            ["hospital", "clinic"].includes(p.kind) &&
            /hospital|clinic|^BHC/i.test(p.name)
          );
        if (filter === "school")
          return (
            p.kind === "school" &&
            /school|academy/i.test(p.name) &&
            !/postgraduate|medical sciences|life sciences/i.test(p.name)
          );
        return true;
      };
      const scored: { entry: PlaceEntry; score: number }[] = [];
      for (const entry of uc.places) {
        if (!matchesFilter(entry)) continue;
        const lower = entry.name.toLowerCase();
        if (!q) {
          scored.push({ entry, score: 1 });
          continue;
        }
        let score = 0;
        if (lower === q) score = 100;
        else if (lower.startsWith(q)) score = 70;
        else if (lower.includes(q)) score = 50;
        else if (tokens.length && tokens.every((t) => lower.includes(t)))
          score = 35;
        else {
          const hits = tokens.filter((t) => t.length > 2 && lower.includes(t));
          if (hits.length) score = hits.length * 12;
        }
        if (score > 0) scored.push({ entry, score });
      }
      scored.sort(
        (a, b) =>
          b.score - a.score || a.entry.name.length - b.entry.name.length,
      );
      return scored.slice(0, limit).map((s) => s.entry);
    },
  };
}

export function pointFromPlace(place: PlaceEntry): Point {
  return { lat: place.lat, lng: place.lng };
}
