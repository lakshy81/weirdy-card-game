import { type Locator, type Page, expect, test } from "@playwright/test";

async function startGame(page: Page, name: string, players: number, address = "/?fast&seed=21") {
  await page.goto(address);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: String(players), exact: true }).click();
  await page.getByRole("button", { name: "Start practice" }).click();
}

/** Plays until the game is over: bids 2, chooses the first suit, and plays the first playable card. */
async function playToTheEnd(page: Page) {
  const gameOver = page.getByRole("dialog", { name: "Game over" });
  for (let step = 0; step < 3000; step++) {
    if (await gameOver.isVisible()) return;
    const bid = page.getByRole("group", { name: "Your bid" });
    const trump = page.getByRole("group", { name: "Choose trump" });
    const next = page.getByRole("button", { name: "Next hand" });
    const playable = page.getByLabel("Your cards").getByRole("button");
    if (await bid.isVisible()) await bid.getByRole("button", { name: "2", exact: true }).click();
    else if (await trump.isVisible()) await trump.getByRole("button").first().click();
    else if (await next.isVisible()) await next.click();
    else if ((await playable.count()) > 0) await playable.first().click();
    else await page.waitForTimeout(15);
  }
  throw new Error("The game didn't end");
}

test("a whole game against computer players, then play again", async ({ page }) => {
  await startGame(page, "Lee", 3);
  await expect(page.getByLabel("Other players").locator(".player")).toHaveCount(2);
  // Seats are numbered in playing order: you are 1, then the players after you.
  await expect(page.getByLabel("Other players").locator(".seat-number")).toHaveText(["2", "3"]);
  await expect(page.getByLabel("You").locator(".seat-number")).toHaveText("1");
  await expect(page.getByLabel("Your cards").locator(".card")).toHaveCount(11);

  await playToTheEnd(page);
  const result = page.getByRole("dialog", { name: "Game over" });
  await expect(result.getByRole("heading")).toHaveText(/win/);
  await expect(result.getByRole("row")).toHaveCount(4); // the heading row and 3 players

  await result.getByRole("button", { name: "Play again" }).click();
  await expect(page.getByText("Hand 1", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Your cards").locator(".card")).toHaveCount(11);
});

test("the end of each hand shows the bids, tricks and points", async ({ page }) => {
  await startGame(page, "Lee", 4);
  const handOver = page.getByRole("dialog", { name: "End of hand" });
  for (let step = 0; step < 1000 && !(await handOver.isVisible()); step++) {
    const bid = page.getByRole("group", { name: "Your bid" });
    const trump = page.getByRole("group", { name: "Choose trump" });
    const playable = page.getByLabel("Your cards").getByRole("button");
    if (await bid.isVisible()) await bid.getByRole("button", { name: "1", exact: true }).click();
    else if (await trump.isVisible()) await trump.getByRole("button").first().click();
    else if ((await playable.count()) > 0) await playable.first().click();
    else await page.waitForTimeout(15);
  }
  await expect(handOver.getByRole("heading")).toHaveText("End of hand 1");
  await expect(handOver.getByRole("row")).toHaveCount(5);
  await expect(handOver.getByRole("row", { name: /Lee/ }).getByRole("cell").nth(1)).toHaveText("1");
  await handOver.getByRole("button", { name: "Next hand" }).click();
  await expect(page.getByText("Hand 2", { exact: true })).toBeVisible();
});

test("only cards of the suit led can be played", async ({ page }) => {
  await startGame(page, "Lee", 6);
  for (let step = 0; step < 1000; step++) {
    const bid = page.getByRole("group", { name: "Your bid" });
    const trump = page.getByRole("group", { name: "Choose trump" });
    if (await bid.isVisible()) await bid.getByRole("button", { name: "0", exact: true }).click();
    else if (await trump.isVisible()) await trump.getByRole("button").first().click();
    else if ((await page.locator(".card.disabled").count()) > 0) break;
    else if ((await page.getByLabel("Your cards").getByRole("button").count()) > 0) {
      await page.getByLabel("Your cards").getByRole("button").first().click();
    } else await page.waitForTimeout(15);
  }
  // Some cards are dimmed, and none of them can be clicked.
  const dimmed = page.getByLabel("Your cards").locator(".card.disabled");
  await expect(dimmed.first()).toBeVisible();
  for (const card of await dimmed.all()) expect(await card.evaluate((el) => el.tagName)).not.toBe("BUTTON");
  // The playable cards are all of the suit led.
  const led = await page.locator(".trick .card").first().getAttribute("aria-label");
  const suit = led!.split(" of ")[1];
  for (const label of await page.getByLabel("Your cards").getByRole("button").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))) {
    expect(label).toContain(`of ${suit}`);
  }
});

test("remembers the name, number of players and computer players' level", async ({ page }) => {
  await page.goto("/?fast&seed=21");
  await expect(page.getByRole("button", { name: "Standard" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Strong" }).click();
  await expect(page.getByText("They count cards")).toBeVisible();
  await page.getByLabel("Your name").fill("Robin");
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Start practice" }).click();
  await page.getByRole("button", { name: "Quit" }).click();
  await expect(page.getByLabel("Your name")).toHaveValue("Robin");
  await expect(page.getByRole("button", { name: "5", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("You and 4 computer players, on this device.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Strong" })).toHaveAttribute("aria-pressed", "true");
});

test("pause holds the computer players until Resume", async ({ page }) => {
  // At normal speed, so the computer players are still mid-move when paused.
  await startGame(page, "Lee", 6, "/?seed=7"); // Five computer players bid before you.
  await page.getByRole("button", { name: "Pause" }).click();
  const paused = page.getByRole("dialog", { name: "Paused" });
  await expect(paused).toBeVisible();
  const status = await page.getByRole("status").textContent();
  await page.waitForTimeout(4500);
  await expect(page.getByRole("status")).toHaveText(status!);
  await paused.getByRole("button", { name: "Resume" }).click();
  await expect(paused).toBeHidden();
  await expect(page.getByRole("status")).not.toHaveText(status!, { timeout: 5000 });
});

/** The value in a row of the game facts table. */
const fact = (page: Page, name: string, within: Page | Locator = page) =>
  within.locator(".fact").filter({ has: page.locator("dt").getByText(name, { exact: true }) }).locator("dd");

test("How to play gives the cards for the number of players chosen", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "3", exact: true }).click();
  await page.getByText("How to play with 3 players").click();
  await expect(fact(page, "Decks")).toHaveText("1");
  await expect(fact(page, "Lowest card")).toHaveText("6");
  await expect(fact(page, "Set aside, unseen")).toHaveText("3");
  await expect(page.getByText("Every card appears twice")).toBeHidden();

  await page.getByRole("button", { name: "5", exact: true }).click();
  await expect(page.getByText("How to play with 5 players")).toBeVisible();
  await expect(fact(page, "Decks")).toHaveText("2");
  await expect(fact(page, "Ranks used")).toHaveText("J, A, K, Q, 10, 9, 8");
  await expect(fact(page, "Lowest card")).toHaveText("8");
  await expect(fact(page, "Cards dealt")).toHaveText("55 (11 each)");
  await expect(fact(page, "Set aside, unseen")).toHaveText("1");
  await expect(page.getByText("even share")).toHaveCount(0);
  await expect(page.getByText("Every card appears twice")).toBeVisible();
});

test("the Rules button shows this game's cards and pauses the game while open", async ({ page }) => {
  await startGame(page, "Lee", 6, "/?seed=7"); // Five computer players bid before you.
  await page.getByRole("button", { name: "Rules" }).click();
  const rules = page.getByRole("dialog", { name: "Rules" });
  await expect(fact(page, "Players", rules)).toHaveText("6");
  await expect(fact(page, "Lowest card", rules)).toHaveText("6");
  await expect(fact(page, "Set aside, unseen", rules)).toHaveText("6");
  const status = await page.getByRole("status").textContent();
  await page.waitForTimeout(2500);
  await expect(page.getByRole("status")).toHaveText(status!);

  await rules.getByRole("button", { name: "Back to the game" }).click();
  await expect(rules).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Paused" })).toBeHidden();
  await expect(page.getByRole("status")).not.toHaveText(status!, { timeout: 5000 });
});

test("the Rules window leaves a paused game paused", async ({ page }) => {
  await startGame(page, "Lee", 3);
  await page.getByRole("button", { name: "Pause" }).click();
  await page.getByRole("dialog", { name: "Paused" }).getByRole("button", { name: "Rules" }).click();
  await expect(page.getByRole("dialog", { name: "Rules" })).toBeVisible();
  await page.getByRole("dialog", { name: "Rules" }).getByRole("button", { name: "Back to the game" }).click();
  await expect(page.getByRole("dialog", { name: "Paused" })).toBeVisible();
});

test("trump cards have a gold border, and the trump suit is shown by the trick", async ({ page }) => {
  await startGame(page, "Lee", 4);
  const chip = page.getByLabel(/^Trump: /);
  for (let step = 0; step < 500 && !(await chip.isVisible()); step++) {
    const bid = page.getByRole("group", { name: "Your bid" });
    const trump = page.getByRole("group", { name: "Choose trump" });
    if (await bid.isVisible()) await bid.getByRole("button", { name: "1", exact: true }).click();
    else if (await trump.isVisible()) await trump.getByRole("button").first().click();
    else await page.waitForTimeout(15);
  }
  const suit = (await chip.getAttribute("aria-label"))!.replace("Trump: ", "");
  const cards = page.getByLabel("Your cards").locator(".card");
  for (const card of await cards.all()) {
    const isTrump = (await card.getAttribute("aria-label"))!.endsWith(`of ${suit}`);
    await expect(card).toHaveClass(isTrump ? /\btrump\b/ : /^(?!.*\btrump\b)/);
  }
});

test("no one is highlighted while a finished trick is shown, then the winner is", async ({ page }) => {
  // At normal speed, so the finished trick is shown for its full 2 seconds.
  await startGame(page, "Lee", 3, "/?seed=7");
  const status = page.getByRole("status");
  for (let step = 0; step < 2000 && !/won the trick/.test((await status.textContent()) ?? ""); step++) {
    const bid = page.getByRole("group", { name: "Your bid" });
    const trump = page.getByRole("group", { name: "Choose trump" });
    const playable = page.getByLabel("Your cards").getByRole("button");
    if (await bid.isVisible()) await bid.getByRole("button", { name: "1", exact: true }).click();
    else if (await trump.isVisible()) await trump.getByRole("button").first().click();
    else if ((await playable.count()) > 0 && /^Your (turn|lead)/.test((await status.textContent()) ?? "")) await playable.first().click();
    else await page.waitForTimeout(25);
  }
  await expect(status).toHaveText(/won the trick/);
  await expect(page.locator(".player.turn")).toHaveCount(0);
  await expect(page.locator(".played.winner")).toHaveCount(1);
  // After the moment, the winner (who leads next) is highlighted.
  await expect(page.locator(".player.turn")).toHaveCount(1, { timeout: 4000 });
});

test("a trick you won is cleared from the table, so it's clear you lead the next one", async ({ page }) => {
  await startGame(page, "Lee", 4);
  const status = page.getByRole("status");
  const won = page.locator(".played.winner figcaption", { hasText: "Lee" });
  for (let step = 0; step < 3000; step++) {
    if (await won.isVisible()) break;
    const bid = page.getByRole("group", { name: "Your bid" });
    const trump = page.getByRole("group", { name: "Choose trump" });
    const next = page.getByRole("button", { name: "Next hand" });
    const playable = page.getByLabel("Your cards").getByRole("button");
    if (await bid.isVisible()) await bid.getByRole("button", { name: "6", exact: true }).click();
    else if (await trump.isVisible()) await trump.getByRole("button").first().click();
    else if (await next.isVisible()) await next.click();
    else if ((await playable.count()) > 0) await playable.last().click();
    else await page.waitForTimeout(10);
  }
  await expect(won).toBeVisible();
  // Then, without anyone playing, the table is cleared and it says it's your lead.
  await expect(page.locator(".trick .card")).toHaveCount(0);
  await expect(status).toHaveText(/Your lead|The (hand|game) is over/);
});

test("the sound switch is remembered, and your box glows when it's your turn", async ({ page }) => {
  await startGame(page, "Lee", 3);
  const sound = page.getByRole("button", { name: "Sound on" });
  await sound.click();
  await expect(page.getByRole("button", { name: "Sound off" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("You").locator(".player.my-turn")).toBeVisible();
  await expect(page.getByLabel("Other players").locator(".my-turn")).toHaveCount(0);
  await page.getByRole("button", { name: "Quit" }).click();
  await page.getByRole("button", { name: "Start practice" }).click();
  await expect(page.getByRole("button", { name: "Sound off" })).toBeVisible();
});

test("a chime plays on each of your turns, also after the phone pauses the page's sound", async ({ page }) => {
  // Counts the tones played, and keeps hold of the sound system so the test can pause it.
  await page.addInitScript(() => {
    const w = window as unknown as { tones: number; audio?: AudioContext };
    w.tones = 0;
    const Original = window.AudioContext;
    window.AudioContext = class extends Original {
      constructor() {
        super();
        w.audio = this;
      }
      override createOscillator() {
        if (this.state === "running") w.tones++;
        return super.createOscillator();
      }
    };
  });
  await startGame(page, "Lee", 3);
  const tones = () => page.evaluate(() => (window as unknown as { tones: number }).tones);
  const bid = page.getByRole("group", { name: "Your bid" });
  await expect(bid).toBeVisible();
  await bid.getByRole("button", { name: "1", exact: true }).click();

  /** Plays the first allowed move each time it's this player's turn, `turns` times. */
  async function playTurns(turns: number) {
    for (let done = 0; done < turns; ) {
      const trump = page.getByRole("group", { name: "Choose trump" });
      const cards = page.getByLabel("Your cards").getByRole("button");
      if (await trump.isVisible()) await trump.getByRole("button").first().click();
      else if ((await cards.count()) > 0) await cards.first().click();
      else {
        await page.waitForTimeout(20);
        continue;
      }
      done++;
    }
  }
  await playTurns(3);
  const before = await tones();
  expect(before).toBeGreaterThanOrEqual(6); // Two notes a turn.
  // The phone pauses the sound (screen dimmed, a notification...), then the person taps again.
  await page.evaluate(() => (window as unknown as { audio: AudioContext }).audio.suspend());
  await playTurns(3);
  expect(await tones()).toBeGreaterThanOrEqual(before + 4);
});

test("iPhones are told how to add the game to the home screen", async ({ browser, page }) => {
  const iphone = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1",
  });
  const onIphone = await iphone.newPage();
  await onIphone.goto("/");
  await expect(onIphone.getByLabel("Install")).toHaveText("To open Weirdy like an app: tap Share, then Add to Home Screen.");
  // Elsewhere there's nothing to show until the browser offers to install (not in a test browser).
  await page.goto("/");
  await expect(page.getByLabel("Install")).toHaveCount(0);
  await iphone.close();
});

test("the start screen credits the game's inventor and the web version's makers", async ({ page }) => {
  await page.goto("/");
  const credits = page.locator(".credits");
  await expect(credits).toContainText("Weirdy was invented by Sundar D. Lakshminarayanan.");
  await expect(credits).toContainText(
    "Web version designed and built by Sundar D. Lakshminarayanan, Geetha B. Lakshminarayanan, Jessica L. Jarecki and Lakshmi N. Bairavasundaram.",
  );
});
