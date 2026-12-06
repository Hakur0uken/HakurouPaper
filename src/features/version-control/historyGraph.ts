import type { VersionRecord } from "../../platform";

// Each occupied lane waits for its next visible ancestor, including across pages.
export function layoutHistory(versions: VersionRecord[]) {
  const lanes: (string | null)[] = [];
  function vacantLane() {
    const free = lanes.indexOf(null);
    return free < 0 ? lanes.length : free;
  }

  return versions.map(({ id, parentIds }) => {
    const incoming = lanes.flatMap((parent, index) => parent === id ? [index] : []);
    const lane = incoming[0] ?? vacantLane();
    for (const track of incoming) lanes[track] = null;
    const through = lanes.flatMap((parent, index) => parent ? [index] : []);
    const outgoing = parentIds.map((parent, index) => {
      // Keep each branch on its own lane until the shared ancestor's row.
      const target = index === 0 ? lane : vacantLane();
      lanes[target] = parent;
      return target;
    });
    const width = Math.max(lane, ...incoming, ...through, ...outgoing) + 1;
    return { lane, incoming, through, outgoing, width };
  });
}
