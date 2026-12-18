import { describe, expect, it } from "vitest";
import { placeLabels } from "./map-labels";

describe("placeLabels", () => {
  it("puts a lone label to the right of its star", () => {
    expect(placeLabels([{ x: 50, y: 50, text: "Jazz" }], 300, 200, 12)[0]).toMatchObject({ side: "right", anchor: "start" });
  });

  it("flips a label near the right edge to the left", () => {
    expect(placeLabels([{ x: 290, y: 50, text: "Thrash" }], 300, 200, 12)[0].side).toBe("left");
  });

  it("moves a label off a neighbour's label", () => {
    // House's right-hand label would cover Techno's dot and label.
    const [house, techno] = placeLabels([{ x: 100, y: 100, text: "House" }, { x: 130, y: 98, text: "Techno" }], 300, 200, 12);
    expect(house.side).not.toBe("right");
    expect(techno.side).toBe("right");
  });

  it("is deterministic", () => {
    const stars = [{ x: 100, y: 100, text: "House" }, { x: 120, y: 105, text: "Synthwave" }, { x: 140, y: 95, text: "Techno" }];
    expect(placeLabels(stars, 300, 200, 11)).toEqual(placeLabels(stars, 300, 200, 11));
  });
});
