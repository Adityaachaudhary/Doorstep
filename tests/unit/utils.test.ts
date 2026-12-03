import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

describe("cn", () => {
  it("keeps a text colour when a type-scale size follows it", () => {
    expect(cn("text-on-primary", "text-body-sm")).toBe("text-on-primary text-body-sm");
    expect(cn("text-caption", "text-success")).toBe("text-caption text-success");
  });

  it("still lets a later size or colour replace an earlier one", () => {
    expect(cn("text-body-sm", "text-body")).toBe("text-body");
    expect(cn("text-fg", "text-danger")).toBe("text-danger");
  });

  it("lets a compound class override size padding", () => {
    expect(cn("h-10 px-4", "h-auto px-0")).toBe("h-auto px-0");
  });
});
