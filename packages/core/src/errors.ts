/** Rzucany przez stuby kontraktu, które czekają na implementację. */
export class NotImplementedError extends Error {
  constructor(
    readonly what: string,
    readonly owner: string,
  ) {
    super(`not implemented: ${what} (TODO(${owner}))`);
    this.name = "NotImplementedError";
  }
}
