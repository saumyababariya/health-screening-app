/** Same codes as the server's 422 bodies: missing_fields | not_eligible_age | invalid_values. */
export class EdgeScoreError extends Error {
  constructor(code, fields = [], message = code) {
    super(message);
    this.name = "EdgeScoreError";
    this.code = code;
    this.fields = fields;
  }
}
