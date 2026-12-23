import { setupServer } from 'msw/node';

/** Tests register their own handlers with server.use(...) from a mock backend. */
export const server = setupServer();
