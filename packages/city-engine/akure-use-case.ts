import directory from "../../world/south-west/ondo/akure/places.json" with { type: "json" };
import catalog from "../../world/south-west/ondo/akure/experiences.json" with { type: "json" };
import {
  createUseCaseRegistry,
  type UseCaseDescriptor,
} from "./use-cases.ts";

export const akureUseCase: UseCaseDescriptor = {
  id: "akure-city-lab",
  name: "Akure City Lab",
  region: "Akure, Ondo State, Nigeria",
  description:
    "Reference civic use case built on the open-source BuildNG 3D engine covering Akure transport corridors, managed motor parks, school shuttles, and healthcare access.",
  defaultOrigin: "Ijapo Estate",
  defaultDestination: "Akure Shopping Mall",
  places: directory.places,
  experiences: catalog,
};

export function defaultUseCaseRegistry() {
  return createUseCaseRegistry([akureUseCase]);
}
