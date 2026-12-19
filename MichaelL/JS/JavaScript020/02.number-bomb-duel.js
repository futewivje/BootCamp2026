import "dotenv/config";
import {
  ReplyKeyboardBuilder,
  InlineKeyboardBuilder,
} from "node-telegram-bot-api";
import { Bot } from "node-telegram-bot-api";
import { run } from "node-telegram-bot-api/node";

const bot = new Bot(process.env.BOT_TOKEN);
const duelRooms = new Map();
const userPrivateStates = new Map();

const join_inline = new InlineKeyboardBuilder()
  .text("join the game", "join")

  .build();

bot.command("duel", async (ctx) => {
  console.log(ctx.chat.type);
  if (ctx.chat.type == "group" || ctx.chat.type == "supergroup") {
    duelRooms.set(ctx.chat.id, {
      state: "LOBBY",
      players: [],
      userids: [],
      currentTurnIndex: 0,
    });

    await ctx.reply("Please join the game! We need 2 people!", {
      reply_markup: join_inline,
    });
  } else if (ctx.chat.type == "private") {
    await ctx.reply("Please go to a group to send /duel !");
  } else {
    console.log("Something went wrong");
  }
});
bot.command("start", async (ctx) => {
  if (ctx.chat.type !== "private") return;

  const param = ctx.message?.text?.split(" ")[1];

  if (!param || !param.startsWith("duel_")) {
    return ctx.reply("Go to a group and send /duel to start a game!");
  }

  const groupId = -Number(param.slice(5));
  const room = duelRooms.get(groupId);

  if (!room) {
    return ctx.reply("This duel room no longer exists.");
  }

  let player = undefined;

  for (const p of room.players) {
    if (p.id == ctx.from.id) {
      player = p;
      break;
    }
  }

  if (player == undefined) {
    return ctx.reply("You are not in this duel.");
  }

  userPrivateStates.set(ctx.from.id, { type: "SET_DUEL_SECRET", groupId });
  await ctx.reply("reply a 4 digits number：");
});

bot.on("message", async (ctx) => {
  if (ctx.chat.type == "private") {
    const text = ctx.message?.text;
    if (!text) return ctx.reply("enter something");

    const userId = ctx.from.id;
    const state = userPrivateStates.get(userId);
    if (!state || state.type != "SET_DUEL_SECRET")
      return ctx.reply("something went wrong");

    if (!/^\d{4}$/.test(text)) {
      return ctx.reply("Please send exactly 4 digits, like 1234.");
    }

    const room = duelRooms.get(state.groupId);
    let player = undefined;
    if (room) {
      for (const p of room.players) {
        if (p.id == userId) {
          player = p;
          break;
        }
      }
    }

    player.secret = text;
    userPrivateStates.delete(userId);

    await ctx.reply("Password saved! Go back to the group.");
    await bot.api.sendMessage({
      chat_id: state.groupId,
      text: `${player.name} has set a password.`,
    });

    if (
      room.players.length === 2 &&
      room.players[0].secret !== null &&
      room.players[1].secret !== null
    ) {
      room.state = "PLAYING";

      const firstPlayer = room.players[room.currentTurnIndex];

      await bot.api.sendMessage({
        chat_id: state.groupId,
        text: `Both passwords are set! The game begins!\n${firstPlayer.name}, it's your turn. Send a 4-digit guess.`,
      });
    }
  } else if (ctx.chat.type === "group" || ctx.chat.type === "supergroup") {
    const guess = ctx.message?.text;
    if (!guess || !/^\d{4}$/.test(guess)) return;

    const room = duelRooms.get(ctx.chat.id);
    if (!room || room.state !== "PLAYING") return;

    const isPlayer = room.players.some((p) => p.id === ctx.from.id);
    if (!isPlayer) return;

    const guesser = room.players[room.currentTurnIndex];
    if (ctx.from.id !== guesser.id) {
      return ctx.reply("It's not your turn.");
    }

    let target;

    if (room.currentTurnIndex == 0) {
      target = room.players[1];
      guesser.attempts++;
      if (guess === target.secret) {
        room.state = "FINISHED";
        return ctx.reply(
          `${guesser.name} guessed it! The password was ${target.secret}.\n${guesser.name} wins in ${guesser.attempts} tries!`,
        );
      }
    } else {
      target = room.players[0];
      guesser.attempts++;
      if (guess === target.secret) {
        room.state = "FINISHED";
        return ctx.reply(
          `${guesser.name} guessed it! The password was ${target.secret}.\n${guesser.name} wins in ${guesser.attempts} tries!`,
        );
      }
    }

    let correctPositions = 0;
    for (let i = 0; i < 4; i++) {
      if (guess[i] === target.secret[i]) correctPositions++;
    }

    if (room.currentTurnIndex == 0) {
      room.currentTurnIndex = 1;
    } else {
      room.currentTurnIndex = 0;
    }

    const nextPlayer = room.players[room.currentTurnIndex];

    await ctx.reply(
      `${guesser.name} guessed ${guess}: ${correctPositions} digit(s) in the right position.\n${nextPlayer.name}, it's your turn.`,
    );
  }
});

bot.on("callback_query", async (ctx) => {
  const room = duelRooms.get(ctx.chat.id);
  const chatId = ctx.chat.id;
  const userId = ctx.from.id;
  const name = ctx.from.first_name;
  const data = ctx.callbackQuery?.data;

  if (data == "join") {
    if (!room || room.state != "LOBBY") {
      return ctx.reply("Currently there is no room to join");
    }

    for (const userid of room.userids) {
      if (userid == userId) {
        return ctx.reply("You are in the Game already");
      }
    }

    if (room.players.length >= 2) {
      return ctx.reply("The players are full");
    }

    room.players.push({ id: userId, name: name, secret: null, attempts: 0 });
    room.userids.push(userId);

    userPrivateStates.set(userId, { type: "SET_DUEL_SECRET", groupId: chatId });

    try {
      await bot.api.sendMessage({
        chat_id: userId,
        text: "reply a 4 digits number：",
      });
    } catch (e) {
      console.log("failed", e);

      const positiveGroupId = Math.abs(chatId);

      const deepLink = `https://t.me/Aden_Arrmicus_bot?start=duel_${positiveGroupId}`;

      const startInline = new InlineKeyboardBuilder()
        .url("Set your password", deepLink)
        .build();

      await ctx.reply(`${name}, please tap the button to set your password!`, {
        reply_markup: startInline,
      });
    }

    await ctx.reply(`Hi，${name}，joined！`);
    await ctx.reply(`${name} is in the game（${room.players.length}/2）`);
  }
});

await run(bot);
