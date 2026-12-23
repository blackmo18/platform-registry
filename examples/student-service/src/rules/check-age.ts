/** Lowest and highest age, both allowed. */
const RANGE = [3, 99] as const;

export function checkAge(age: number): true {
  if (age < RANGE[0] || age > RANGE[1]) throw new Error("AGE_OUT_OF_RANGE");
  return true;
}
