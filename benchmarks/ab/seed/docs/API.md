# teamboard API

Base URL: `http://localhost:3000`. All bodies are JSON.

## List users

`GET /users?page=N` returns `{ users, total, page }`, 2 users per page. Pages start at 1.

## Get a user

`GET /users/:id` returns the user. `id` is a positive integer.

## Create a user

`POST /users` with `{ name, email, team }` returns the new user with status 201.
