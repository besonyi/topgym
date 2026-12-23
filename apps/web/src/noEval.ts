import { config } from 'zod';

// To be fast, Zod tries whether it may make code from text. The security policy on the server
// forbids that, and the browser reports each try. Zod asks this when a schema is made, so this
// file has to come before every schema.
config({ jitless: true });
