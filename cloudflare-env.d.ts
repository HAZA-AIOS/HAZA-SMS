// Keep Worker bindings scoped so runtime globals do not override browser types.
declare module "cloudflare:workers" {
  import type { D1Database, R2Bucket } from "@cloudflare/workers-types";
  export const env: {
    DB: D1Database;
    BUCKET: R2Bucket;
    OPENAI_API_KEY?: string;
    OPENAI_MODEL?: string;
    OPENAI_TRANSCRIBE_MODEL?: string;
    BIOMETRIC_ENCRYPTION_KEY?: string;
    WHATSAPP_ACCESS_TOKEN?: string;
    WHATSAPP_APP_SECRET?: string;
    WHATSAPP_WEBHOOK_VERIFY_TOKEN?: string;
    WHATSAPP_GRAPH_VERSION?: string;
    EMAIL_API_KEY?: string;
    LIVE_CLASSES_ENCRYPTION_KEY?: string;
    EMAIL_CREDENTIAL_ENCRYPTION_KEY?: string;
    CAMPUS_COMMUNICATION_CREDENTIAL_KEY?: string;
    EMAIL_SENDER_DOMAIN?: string;
    EMAIL_SENDER_ORGANIZATION_ID?: string;
    EMAIL_WEBHOOK_SECRET?: string;
  };
}
