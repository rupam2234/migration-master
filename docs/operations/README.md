# Operations documentation

Operational design describes how the system is verified, promoted, deployed,
and maintained.

- [`ci-cd/CI-CD Pipeline System Design.md`](ci-cd/CI-CD%20Pipeline%20System%20Design.md)
  documents continuous integration, database migration promotion, application
  deployment, cleanup jobs, failure behavior, and release ownership.

Keep runnable instructions in repository scripts and workflow definitions when
they would otherwise duplicate implementation detail. This directory should
remain the source for operational intent, boundaries, and failure semantics.
