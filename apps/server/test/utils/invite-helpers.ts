import type { INestApplication } from '@nestjs/common';
import { InviteService } from '../../src/server/invite.service';

/** Keep private-server fixtures on the real authorized invitation path. */
export async function joinWithInvite(app: INestApplication, serverId: string, ownerId: string, userId: string) {
  const invites = app.get(InviteService);
  const invite = await invites.create(serverId, {}, ownerId);
  return invites.useInvite(invite.code, userId);
}
