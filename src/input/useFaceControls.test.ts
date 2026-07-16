import { describe, expect, it } from "vitest";
import { createWebcamMappedProfile } from "../controlDefaults";
import { mapWebcamPose } from "./useFaceControls";

describe("webcam frame mapping", () => {
  const profile = createWebcamMappedProfile();

  it("keeps the center of the webcam frame neutral", () => {
    expect(mapWebcamPose({ x: 0.5, y: 0.5, confidence: 1 }, profile)).toMatchObject({ x: 0, y: 0 });
  });

  it("maps webcam edges with the approved sensitivity and flip directions", () => {
    expect(mapWebcamPose({ x: 0, y: 0.5, confidence: 1 }, profile).x).toBe(-0.9);
    expect(mapWebcamPose({ x: 1, y: 0.5, confidence: 1 }, profile).x).toBe(0.9);
    expect(mapWebcamPose({ x: 0.5, y: 0, confidence: 1 }, profile).y).toBe(-1);
    expect(mapWebcamPose({ x: 0.5, y: 1, confidence: 1 }, profile).y).toBe(1);
  });
});
