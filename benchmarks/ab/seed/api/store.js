let nextId = 1;
const users = [];

export function createUser({ name, email, team }) {
  const user = { id: nextId++, name, email, team };
  users.push(user);
  return user;
}

export function getUser(id) {
  return users.find((u) => u.id === id) ?? null;
}

/** Users in creation order, `size` per page, pages numbered from 1. */
export function listUsers(page, size) {
  const start = (page - 1) * size;
  return { users: users.slice(start, start + size), total: users.length, page };
}

export function reset() {
  users.length = 0;
  nextId = 1;
}
