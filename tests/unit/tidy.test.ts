import { describe, expect, it } from "vitest";
import { tidyArms } from "@/core/tidy";

const SRC = `processes:
  - id: check # a step
    next:
      on: lookup   # the answer decides
      when:
        - 1 row then reject   # first
        - "status: taken then reject"
        - 'gone  then  reject'
        - a then b then c-d: { pass: [X] }
        - 0 rows -> keep
        - else then end
`;

describe("npm run tidy", () => {
  it("rewrites then to -> in arms, keeping comments, quoting and spacing byte for byte", () => {
    const { text, changed } = tidyArms(SRC);
    expect(changed).toBe(5);
    expect(text).toBe(
      SRC.replace("1 row then reject", "1 row -> reject")
        .replace('"status: taken then reject"', '"status: taken -> reject"')
        .replace("'gone  then  reject'", "'gone  ->  reject'")
        .replace("a then b then c-d:", "a then b -> c-d:")
        .replace("else then end", "else -> end"),
    );
  });

  it("changes nothing the second time, and leaves then outside a branch alone", () => {
    const once = tidyArms(SRC).text;
    expect(tidyArms(once)).toEqual({ text: once, changed: 0 });
    const other = "description: validate then save\nnext:\n  - to: save\n";
    expect(tidyArms(other)).toEqual({ text: other, changed: 0 });
  });
});
