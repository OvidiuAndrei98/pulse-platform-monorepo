# Development

Use the verified commands in [project profile](project-profile.md). Before setup, identify required runtimes, package manager, lockfile, external services, and configuration samples from the repository. Preserve the project's toolchain rather than replacing it with the agent's preferred stack.

Use separate local ports, databases, artifact paths, and service names for concurrent checkouts when they can interfere. Confirm an existing server belongs to this checkout before reusing it.

Setup, server startup, migrations, and database reset are distinct operations. Before destructive test setup, verify the target is disposable and that reset is authorized. Never infer that a database is safe from its name alone. Register cleanup for created test records without deleting unrelated data.

Use synthetic fixtures or sanitized exports. Document unavailable dependencies and the checks they prevent. Keep local configuration private; maintain a secret-free configuration example for onboarding.

For a new repository, add only the runnable scripts and CI checks needed by the selected stack. Update the profile after verifying them. Documentation of a command is not proof that the command exists or succeeds.
