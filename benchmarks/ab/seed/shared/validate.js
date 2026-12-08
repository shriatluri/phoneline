/** Returns an error message, or null if `input` is a valid new user. */
export function validateNewUser(input) {
  if (!input || typeof input !== "object") return "body must be an object";
  if (typeof input.name !== "string" || input.name.trim() === "") return "name is required";
  if (typeof input.email !== "string" || !input.email.includes("@")) return "email is invalid";
  if (typeof input.team !== "string") return "team is required";
  return null;
}

/** Parses a user id from a URL segment. Returns null if it isn't one. */
export function parseUserId(segment) {
  const id = Number(segment);
  return Number.isInteger(id) && id > 0 ? id : null;
}
