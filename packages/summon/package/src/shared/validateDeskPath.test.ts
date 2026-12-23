import { describe, expect, it } from "vitest";
import validateDeskPath from "./validateDeskPath.js";

describe("validateDeskPath", () => {
  it("accepts relative directories, nested or not, and numbered names", () => {
    expect(validateDeskPath("desk")).toBe(true);
    expect(validateDeskPath("docs/desk/")).toBe(true);
    expect(validateDeskPath("exhibits/03.desk")).toBe(true);
  });

  it("refuses what would write outside the working directory, naming the desk", () => {
    expect(validateDeskPath("")).toBe(
      "Desk directory is required (for example desk, docs/desk or exhibits/03.desk)",
    );
    expect(validateDeskPath("/tmp/desk")).toContain("Desk directory");
    expect(validateDeskPath("../desk")).toContain('".."');
  });

  it("refuses segments that are not names", () => {
    expect(validateDeskPath("my_desk")).toContain('"my_desk"');
    expect(validateDeskPath("./desk")).toContain('"."');
    expect(validateDeskPath(".hidden")).toContain('".hidden"');
  });
});
