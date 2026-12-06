/** A small client for the teamboard API. */
export function createClient(baseUrl, { fetchImpl = fetch } = {}) {
  async function request(path, init) {
    const res = await fetchImpl(`${baseUrl}${path}`, init);
    const body = await res.json();
    if (!res.ok) throw new Error(`${res.status}: ${body.error}`);
    return body;
  }

  return {
    /** One page of users: { users, total, page }. */
    listUsers: (page = 1) => request(`/users?page=${page}`),
    getUser: (id) => request(`/users/${Number(id)}`),
    createUser: (user) =>
      request("/users", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(user) }),
  };
}
