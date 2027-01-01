import {
  readLocation,
  type GoogleEarthView,
} from "../../packages/world-sdk/location.ts";
import type { Point } from "../../packages/world-sdk/places.ts";

function normal(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\brd\b/g, "road")
    .replace(/\bst$/, "street")
    .replace(/\bave\b/g, "avenue");
}

const aliases: Record<string, string[]> = {
  "federal university of technology akure": ["futa", "futa campus"],
  "national open university of nigeria akure": [
    "noun",
    "noun akure",
    "open university",
    "national open university",
  ],
  "akure southwest": ["south west", "akure south west", "southwest"],
  "akure northwest": ["north west", "akure north west", "northwest"],
  "akure south": ["city centre", "city center"],
};

// Accept one missing, extra, wrong or transposed letter in longer words.
function closeWord(a: string, b: string) {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b))
    return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length)
    return (
      a.slice(i + Number(a.length > b.length)) ===
      b.slice(i + Number(b.length > a.length))
    );
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      b[i] === a[i + 1] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}

export function matchScore(text: string, query: string) {
  const name = normal(text.split(" · ")[0]);
  const q = normal(query);
  if (!q || name === "full extent") return Infinity;
  if (name === q) return 0;
  if (Object.hasOwn(aliases, name) && aliases[name].includes(q)) return 1;
  const terms = q.split(" ");
  const words = normal(text).split(" ");
  if (name.startsWith(q)) return 2;
  if (terms.every((t) => words.some((w) => w.startsWith(t)))) return 3;
  if (name.replaceAll(" ", "").includes(q.replaceAll(" ", ""))) return 4;
  if (terms.every((t) => words.some((w) => w === t || closeWord(t, w))))
    return 5;
  return Infinity;
}

export function takeMeTo(
  select: HTMLSelectElement,
  visit: (key: string) => void,
  visitLocation?: (loc: {
    point: Point;
    earthView?: GoogleEarthView;
  }) => void,
) {
  const search = document.createElement("div");
  search.className = "streetSearch";
  search.setAttribute("role", "search");
  search.innerHTML = `<label for="destination">Take Me To</label>
    <div class="searchRow"><input id="destination" type="search" placeholder="Place, street or Google Earth URL" autocomplete="off" enterkeyhint="go">
    <button class="green" type="button">Go</button></div>
    <div class="streetResults" hidden></div>`;
  select.before(search);
  const input = search.querySelector("input")!;
  const results = search.querySelector<HTMLElement>(".streetResults")!;
  const go = search.querySelector("button")!;
  function tryLocation() {
    if (!visitLocation) return null;
    try {
      return readLocation(input.value);
    } catch {
      return null;
    }
  }
  function filter() {
    results.replaceChildren();
    results.hidden = !input.value.trim();
    if (results.hidden) return;
    const loc = tryLocation();
    if (loc) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = loc.earthView
        ? `Fly to Google Earth view (${loc.point.lat.toFixed(4)}, ${loc.point.lng.toFixed(4)})`
        : `Fly to coordinates (${loc.point.lat.toFixed(4)}, ${loc.point.lng.toFixed(4)})`;
      button.onmousedown = (e) => e.preventDefault();
      button.onclick = () => {
        results.hidden = true;
        input.value = "";
        input.blur();
        visitLocation?.(loc);
      };
      results.append(button);
      return;
    }
    const matches = Array.from(select.options, (option) => ({
      option,
      score: matchScore(option.text, input.value),
    }))
      .filter((m) => Number.isFinite(m.score))
      .sort(
        (a, b) =>
          a.score - b.score || a.option.text.length - b.option.text.length,
      );
    if (!matches.length)
      results.textContent = "No mapped matches. Try a nearby street or paste a Google Earth URL.";
    for (const { option } of matches.slice(0, 10)) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = option.text;
      button.onmousedown = (e) => e.preventDefault();
      button.onclick = () => {
        results.hidden = true;
        input.value = "";
        input.blur();
        visit(option.value);
      };
      results.append(button);
    }
  }
  input.oninput = filter;
  input.onfocus = filter;
  go.onclick = () => {
    input.focus();
    filter();
    results.querySelector("button")?.click();
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter" && e.target === input) {
      e.preventDefault();
      go.click();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      input.focus();
      results.hidden = true;
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (results.hidden) filter();
      const buttons = Array.from(results.querySelectorAll("button"));
      const i = buttons.indexOf(e.target as HTMLButtonElement);
      if (e.key === "ArrowDown")
        buttons[Math.min(i + 1, buttons.length - 1)]?.focus();
      else (buttons[i - 1] ?? input).focus();
    }
  };
  search.addEventListener("focusout", (e) => {
    if (!search.contains(e.relatedTarget as Node)) results.hidden = true;
  });
}
