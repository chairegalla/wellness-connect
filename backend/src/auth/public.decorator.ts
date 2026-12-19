import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE = 'auth:public';

/** Opens a route to callers who are not signed in. Every other route needs an access token. */
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);
