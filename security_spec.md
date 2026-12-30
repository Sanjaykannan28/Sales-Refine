# SalesLift Firestore Security Specification

## Data Invariants
1. Every document under `/users/{userId}` belongs exclusively to `userId` (`request.auth.uid == userId`).
2. Cross-user reads, lists, creates, updates, and deletes are strictly denied.
3. Unauthenticated users cannot read or write any Firestore document; guest mode operates entirely in browser `localStorage`.
4. All writes require verified email (`request.auth.token.email_verified == true`).
5. Every ID path variable matches `^[a-zA-Z0-9_\\-]+$` and length `<= 128`.
6. Every document write enforces `ownerId == request.auth.uid`, strict key allowlists on create, and `affectedKeys().hasOnly(...)` on update.
7. `ownerId`, `projectId`, `datasetId`, `id`, and `createdAt` are immutable after creation.
8. Chunk row arrays are strictly bounded (`<= 450` rows per chunk) to respect Firestore's 1 MB document limit.

## Dirty Dozen Test Payloads
1. Unauthenticated read of `/users/alice/projects/p1` → DENIED.
2. User `bob` attempting to read `/users/alice/projects/p1` → DENIED.
3. User `bob` attempting to list `/users/alice/projects` → DENIED.
4. User `alice` creating a project with `ownerId: "bob"` (identity spoofing) → DENIED.
5. User `alice` creating a project with shadow field `isAdmin: true` → DENIED.
6. User `alice` creating a project with 200-char ID or invalid ID characters (`../evil`) → DENIED.
7. User `alice` creating a project with `name` > 120 chars → DENIED.
8. User `alice` updating a project to mutate `ownerId` or `createdAt` → DENIED.
9. User `alice` creating a project when `email_verified == false` → DENIED.
10. User `alice` creating a dataset chunk with 1000 rows (exceeds bound) → DENIED.
11. User `alice` creating a dataset under a non-existent `projectId` (orphan write) → DENIED.
12. User `alice` creating an `aiMessage` with `role: "system"` or empty content → DENIED.
