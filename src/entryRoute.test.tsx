import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { resolveEntryRoute } from "./entryRoute";
import { MainMenu } from "./screens";

describe("public and control-lab entry behavior", () => {
  it("keeps the public menu free of Admin navigation", () => {
    render(<MainMenu onPlay={vi.fn()} onDemo={vi.fn()} />);

    expect(screen.getByRole("button", { name: /start campaign/i })).toBeInTheDocument();
    expect(screen.queryByText(/admin settings|control lab/i)).not.toBeInTheDocument();
  });

  it("opens the unlinked control lab only on its dedicated route", () => {
    expect(resolveEntryRoute("/")).toBe("public");
    expect(resolveEntryRoute("/play/bombs-away/")).toBe("public");
    expect(resolveEntryRoute("/control-lab/")).toBe("control-lab");
    expect(resolveEntryRoute("/play/bombs-away/control-lab/")).toBe("control-lab");
  });

  it("blocks former review-board paths", () => {
    expect(resolveEntryRoute("/artboard/index.html")).toBe("blocked-review");
    expect(resolveEntryRoute("/play/bombs-away/soundboard/")).toBe("blocked-review");
  });
});
