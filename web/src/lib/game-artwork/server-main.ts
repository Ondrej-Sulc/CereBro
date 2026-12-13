import { createArtworkServer } from "./server";

const server = createArtworkServer();
server.listen(Number(process.env.PORT ?? 8080), process.env.ARTWORK_BIND_HOST ?? "::");
process.once("SIGTERM", () => server.close());
