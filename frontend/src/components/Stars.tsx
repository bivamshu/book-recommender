/** "★★★★½" for 4.5 */
export const starText = (rating: number) =>
  "★".repeat(Math.floor(rating)) + (rating % 1 ? "½" : "");

const STEPS = Array.from({ length: 10 }, (_, index) => 5 - index / 2);

export function RatingSelect(props: {
  value: number | null;
  disabled?: boolean;
  onChange: (rating: number | null) => void;
}) {
  return (
    <select
      value={props.value ?? ""}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.target.value ? Number(event.target.value) : null)}
    >
      <option value="">Not rated</option>
      {STEPS.map((step) => (
        <option key={step} value={step}>
          {starText(step)} ({step})
        </option>
      ))}
    </select>
  );
}
