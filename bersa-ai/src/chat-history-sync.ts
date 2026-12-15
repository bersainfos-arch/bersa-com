import type { Chat } from "./chat-history";
import {
  BersaChatSyncError,
  createCloudChat,
  listCloudChats,
  updateCloudChat,
} from "./chat-cloud-sync";

export type ChatSyncResult = {
  chats: Chat[];
  uploaded: number;
  downloaded: number;
  conflicts: string[];
};

/**
 * Reconcile one local snapshot with the authenticated cloud copy.
 * Newer local records are uploaded with optimistic revisions; newer cloud
 * records are downloaded. Missing records are never interpreted as deletions.
 * A per-record failure leaves the local record intact.
 */
function preserveLocalAttachments(local: Chat, cloud: Chat): Chat {
  const localMessages = new Map(local.messages.map((message) => [message.id, message]));
  return {
    ...cloud,
    messages: cloud.messages.map((message) => {
      const localMessage = localMessages.get(message.id);
      return localMessage?.imageUrl ? { ...message, imageUrl: localMessage.imageUrl } : message;
    }),
  };
}

export async function synchronizeChatHistory(
  localChats: Chat[],
  accessToken: string,
  fetcher: typeof fetch = fetch,
): Promise<ChatSyncResult> {
  const remote = await listCloudChats(accessToken, fetcher);
  const remoteById = new Map(remote.chats.map((chat) => [chat.id, chat]));
  const deletedIds = new Set(remote.deletedIds);
  const localIds = new Set(localChats.map((chat) => chat.id));
  const merged = new Map<string, Chat>();
  let uploaded = 0;
  let downloaded = 0;
  const conflicts: string[] = [];

  for (const local of localChats) {
    if (deletedIds.has(local.id)) continue;
    const cloud = remoteById.get(local.id);
    if (!cloud) {
      try {
        await createCloudChat(local, accessToken, fetcher);
        uploaded += 1;
        merged.set(local.id, local);
      } catch (error) {
        if (error instanceof BersaChatSyncError && error.status === 409) {
          conflicts.push(local.id);
        }
        merged.set(local.id, local);
      }
      continue;
    }

    const localTime = Number.isFinite(local.updatedAt) ? local.updatedAt : 0;
    const cloudTime = Number.isFinite(cloud.updatedAt) ? cloud.updatedAt : 0;
    if (localTime > cloudTime) {
      // The API's list currently exposes the revision in its row, so fetch it
      // from the list response metadata maintained by listCloudChats below.
      const revision = remote.revisions[local.id];
      if (!revision) {
        conflicts.push(local.id);
        merged.set(local.id, local);
        continue;
      }
      try {
        await updateCloudChat(local, revision, accessToken, fetcher);
        uploaded += 1;
        merged.set(local.id, local);
      } catch (error) {
        if (error instanceof BersaChatSyncError && error.status === 409) conflicts.push(local.id);
        merged.set(local.id, local);
      }
    } else {
      merged.set(cloud.id, localIds.has(cloud.id)
        ? preserveLocalAttachments(localChats.find((chat) => chat.id === cloud.id)!, cloud)
        : cloud);
      downloaded += 1;
    }
  }

  for (const cloud of remote.chats) {
    if (!localIds.has(cloud.id)) {
      merged.set(cloud.id, cloud);
      downloaded += 1;
    }
  }

  return {
    chats: [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30),
    uploaded,
    downloaded,
    conflicts,
  };
}
