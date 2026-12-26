/** An error, announced to screen readers. Nothing when there's no message. */
export const Problem = ({ message }: { message: string }) =>
  message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
