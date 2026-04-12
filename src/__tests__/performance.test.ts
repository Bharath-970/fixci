import { describe, it, expect } from "vitest";
import { parseLogs } from "../core/parser.js";

describe("Performance & Truncation", () => {
  it("handles extremely large logs without hanging ($O(1)$ context deduplication)", () => {
    // Generate 100,000 lines of junk
    const lines = Array.from({ length: 100000 }, (_, i) => `Line ${i}: some junk data here`);
    // Inject a few errors
    lines[10] = "error: Something went wrong early on";
    lines[50000] = "FAIL: mid-log failure";
    lines[99999] = "TypeError: final death at the end";
    
    const largeLogs = lines.join("\n");
    const start = Date.now();
    
    const result = parseLogs(largeLogs);
    const duration = Date.now() - start;

    expect(duration).toBeLessThan(1000); // Should be sub-second
    expect(result.warning).toContain("Large log detected");
    expect(result.errorLines).toContain("TypeError: final death at the end");
    // Should NOT contain the early error due to tail-clipping
    expect(result.errorLines).not.toContain("error: Something went wrong early on");
    
    // Check that context extraction didn't explode
    expect(result.context.length).toBeLessThan(5000);
  });

  it("prioritizes the end of the log in large files", () => {
    const lines = Array.from({ length: 20000 }, (_, i) => `Line ${i}`);
    lines[19990] = "FAIL: very close to the end";
    
    const result = parseLogs(lines.join("\n"));
    expect(result.errorLines).toContain("FAIL: very close to the end");
  });
});
