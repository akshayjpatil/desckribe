/** An expected failure whose message is safe to show to the user. */
export class DesckribeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DesckribeError';
  }
}
