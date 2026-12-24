import { GrammyError, InputFile, InlineKeyboard, type Api, type Context } from "grammy";
import { trimCaption } from "./cards.js";
import { getLastScreenMessageId, setLastScreenMessageId, trackMessageId, trackAndSetLastScreenMessageId, getMediaCacheFileId, setMediaCacheFileId, deleteMediaCacheFileId } from "./db.js";

export type PhotoScreen = {
  photo: Buffer | string | (() => Buffer | Promise<Buffer>); // PNG buffer, file_id/url, or lazy renderer
  caption: string;
  keyboard?: InlineKeyboard;
  filename?: string;
  cacheKey?: string; // for static/semi-static screens: reuse Telegram file_id
};

const staticPhotoFileIdCache = new Map<string, string>();

function isNotModified(e: unknown) {
  return e instanceof GrammyError && /message is not modified/i.test(e.description);
}

function isBadFileId(e: unknown) {
  if (!(e instanceof GrammyError)) return false;
  const d = (e.description || "").toLowerCase();
  return d.includes("wrong file identifier") || d.includes("file_id_invalid") || d.includes("wrong type of the web page content") || d.includes("failed to get http url content");
}

function toInputFile(photo: Buffer | string, filename = "screen.png") {
  if (typeof photo === "string") return photo; // file_id or URL
  return new InputFile(photo, filename);
}

async function resolvePhotoInput(screen: PhotoScreen): Promise<Buffer | string> {
  if (screen.cacheKey) {
    const mem = staticPhotoFileIdCache.get(screen.cacheKey);
    if (mem) return mem;
    const dbId = await getMediaCacheFileId(screen.cacheKey).catch(() => null);
    if (dbId) {
      staticPhotoFileIdCache.set(screen.cacheKey, dbId);
      return dbId;
    }
  }
  return await materializePhoto(screen.photo);
}

async function materializePhoto(photo: PhotoScreen["photo"]): Promise<Buffer | string> {
  if (typeof photo === "function") return await photo();
  return photo;
}

function rememberPhotoFileId(cacheKey: string | undefined, sent: any) {
  if (!cacheKey) return;
  const photos = Array.isArray(sent?.photo) ? sent.photo : [];
  const fileId = photos[photos.length - 1]?.file_id;
  if (typeof fileId === "string" && fileId) {
    const prev = staticPhotoFileIdCache.get(cacheKey);
    staticPhotoFileIdCache.set(cacheKey, fileId);
    if (prev !== fileId) void setMediaCacheFileId(cacheKey, fileId).catch(() => undefined);
  }
}

async function clearCachedFileId(cacheKey?: string) {
  if (!cacheKey) return;
  staticPhotoFileIdCache.delete(cacheKey);
  await deleteMediaCacheFileId(cacheKey).catch(() => undefined);
}

export async function safeDeleteMessage(api: Api, chatId: number | string, msgId: number | null | undefined) {
  if (!msgId || !Number.isInteger(msgId) || msgId <= 0) return false;
  try {
    await api.deleteMessage(chatId, msgId);
    return true;
  } catch {
    return false;
  }
}

async function sendPhoto(ctx: Context, screen: PhotoScreen, photo: Buffer | string) {
  const caption = trimCaption(screen.caption, 1024);
  const sent = await ctx.replyWithPhoto(toInputFile(photo, screen.filename), {
    caption,
    parse_mode: "HTML",
    reply_markup: screen.keyboard
  });
  rememberPhotoFileId(screen.cacheKey, sent);
  return sent;
}

export async function showPhotoScreen(ctx: Context, screen: PhotoScreen) {
  const caption = trimCaption(screen.caption, 1024);
  const msg: any = ctx.callbackQuery?.message;
  const hasPhoto = !!msg?.photo;
  const chatId = ctx.chat?.id ?? msg?.chat?.id;
  const userId = String(ctx.from?.id ?? "");

  let photo = await resolvePhotoInput(screen);

  if (msg && hasPhoto) {
    const tryEdit = async (p: Buffer | string) => {
      return await ctx.editMessageMedia({
        type: "photo" as const,
        media: toInputFile(p, screen.filename),
        caption,
        parse_mode: "HTML" as const
      }, { reply_markup: screen.keyboard });
    };

    try {
      const edited = await tryEdit(photo);
      rememberPhotoFileId(screen.cacheKey, edited);
      // last_screen_message_id уже этот же message_id; лишняя запись в БД не нужна.
      return msg;
    } catch (e) {
      if (isNotModified(e)) {
        return msg;
      }
      if (screen.cacheKey && typeof photo === "string" && isBadFileId(e)) {
        await clearCachedFileId(screen.cacheKey);
        photo = await materializePhoto(screen.photo);
      }

      // fallback: if edit failed, replace message (delete old photo message, then send fresh)
      try {
        await ctx.editMessageCaption({ caption, parse_mode: "HTML", reply_markup: screen.keyboard });
        if (chatId && msg.message_id) await setLastScreenMessageId(userId, msg.message_id).catch(() => undefined);
        return msg;
      } catch (e2) {
        if (isNotModified(e2)) {
          if (chatId && msg.message_id) await setLastScreenMessageId(userId, msg.message_id).catch(() => undefined);
          return msg;
        }
        console.error("editMessageMedia/editCaption failed, fallback to sendPhoto:", (e as Error)?.message ?? e);
        if (chatId && msg.message_id) await safeDeleteMessage(ctx.api, chatId, msg.message_id).catch(() => undefined);
        const sent = await sendPhoto(ctx, screen, photo);
        if (userId) {
          await setLastScreenMessageId(userId, sent.message_id).catch(() => undefined);
          void trackMessageId(userId, sent.message_id).catch(() => undefined);
        }
        return sent;
      }
    }
  }

  // callback without photo or new screen: delete old screen and callback message, then send fresh photo
  if (chatId) {
    const oldScreenId = await getLastScreenMessageId(userId).catch(() => null);
    const deletions: Promise<any>[] = [];
    if (oldScreenId && oldScreenId !== msg?.message_id) deletions.push(safeDeleteMessage(ctx.api, chatId, oldScreenId));
    if (msg?.message_id && !hasPhoto) deletions.push(safeDeleteMessage(ctx.api, chatId, msg.message_id));
    if (deletions.length) await Promise.allSettled(deletions);
  }

  try {
    const sent = await sendPhoto(ctx, screen, photo);
    if (userId) {
      await setLastScreenMessageId(userId, sent.message_id).catch(() => undefined);
      void trackMessageId(userId, sent.message_id).catch(() => undefined); // background
    }
    return sent;
  } catch (e) {
    if (screen.cacheKey && typeof photo === "string" && isBadFileId(e)) {
      await clearCachedFileId(screen.cacheKey);
      const rendered = await materializePhoto(screen.photo);
      const sent = await sendPhoto(ctx, screen, rendered);
      if (userId) {
        await setLastScreenMessageId(userId, sent.message_id).catch(() => undefined);
        void trackMessageId(userId, sent.message_id).catch(() => undefined);
      }
      return sent;
    }
    throw e;
  }
}
