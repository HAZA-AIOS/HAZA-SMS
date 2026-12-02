// Shared by note editors and all resource write paths; never silently truncate teaching content.
export const RESOURCE_TEXT_LIMIT = 20_000;
export const resourceText = (value: unknown) => String(value ?? "").trim();
export const resourceTextError = `Resource content exceeds ${RESOURCE_TEXT_LIMIT.toLocaleString("en-US")} characters. Shorten it or upload it as a file.`;
