// Online play: separate browsers (each like its own phone) in one game, through the test server.
// The test server runs with WEIRDY_FAST: computer players move at once and a turn lasts 3 seconds.

import { type Browser, type Page, expect, test } from "@playwright/test";

async function newPlayer(browser: Browser, name: string, address = "/") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(address);
  await page.getByLabel("Your name").fill(name);
  return page;
}

/** The host creates a game; returns its code. */
async function createGame(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create a game" }).click();
  const code = page.locator(".code");
  await expect(code).toHaveText(/^[A-Z2-9]{4}$/);
  return (await code.textContent())!;
}

async function joinGame(page: Page, code: string) {
  await page.getByPlaceholder("ABCD").fill(code);
  await page.getByRole("button", { name: "Join game" }).click();
  await expect(page.locator(".code")).toHaveText(code);
}

test("friends join with a code, the host adds a computer player and starts", async ({ browser }) => {
  const host = await newPlayer(browser, "Ana");
  const code = await createGame(host);
  await expect(host).toHaveURL(new RegExp(`room=${code}`));
  await expect(host.getByRole("button", { name: "Start game" })).toBeDisabled();

  const friend = await newPlayer(browser, "Ben");
  await joinGame(friend, code);
  await expect(friend.getByText("Waiting for Ana to start the game.")).toBeVisible();
  await expect(friend.getByRole("button", { name: "Start game" })).toHaveCount(0);
  await expect(host.locator(".seats li")).toHaveCount(2);

  await host.getByRole("button", { name: "Add computer player" }).click();
  await expect(friend.locator(".seats li")).toHaveCount(3);
  // The host chooses how well the computer players play; the friend is told.
  await expect(friend.getByText("Computer players: Standard.")).toBeVisible();
  await host.getByRole("button", { name: "Strong" }).click();
  await expect(host.getByRole("button", { name: "Strong" })).toHaveAttribute("aria-pressed", "true");
  await expect(friend.getByText("Computer players: Strong.")).toBeVisible();
  await expect(friend.getByRole("button", { name: "Strong" })).toHaveCount(0);
  await host.getByRole("button", { name: "Start game" }).click();

  for (const page of [host, friend]) {
    await expect(page.getByText("Hand 1", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Your cards").locator(".card")).toHaveCount(11);
    await expect(page.getByLabel("Other players").locator(".player")).toHaveCount(2);
  }
  // The friend (seat 2) sees the players after them: the computer player (3), then the host (1).
  await expect(friend.getByLabel("Other players").locator(".seat-number")).toHaveText(["3", "1"]);
  await expect(friend.getByLabel("You").locator(".seat-number")).toHaveText("2");
  // Only the host can pause.
  await expect(host.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(friend.getByRole("button", { name: "Pause" })).toHaveCount(0);
  await expect(friend.getByRole("button", { name: "Leave" })).toBeVisible();
});

test("a shared link opens straight to joining that game", async ({ browser }) => {
  const host = await newPlayer(browser, "Ana");
  const code = await createGame(host);
  const friend = await newPlayer(browser, "Ben", `/?room=${code}`);
  await expect(friend.getByRole("button", { name: "Create a game" })).toHaveCount(0);
  await expect(friend.getByPlaceholder("ABCD")).toHaveValue(code);
  await friend.getByRole("button", { name: "Join game" }).click();
  await expect(host.locator(".seats li")).toHaveCount(2);
});

test("a code that doesn't exist says so", async ({ browser }) => {
  const page = await newPlayer(browser, "Ben");
  await page.getByPlaceholder("ABCD").fill("ZZZZ");
  await page.getByRole("button", { name: "Join game" }).click();
  await expect(page.getByRole("alert")).toContainText("no game with that code");
  await expect(page.getByLabel("Your name")).toBeVisible();
});

/** Starts a game of the host, a friend and a computer player. */
async function startThree(browser: Browser) {
  const host = await newPlayer(browser, "Ana");
  const code = await createGame(host);
  const friend = await newPlayer(browser, "Ben");
  await joinGame(friend, code);
  await host.getByRole("button", { name: "Add computer player" }).click();
  await host.getByRole("button", { name: "Start game" }).click();
  await expect(friend.getByText("Hand 1", { exact: true })).toBeVisible();
  return { host, friend, code };
}

test("reactions show to everyone", async ({ browser }) => {
  const { host, friend } = await startThree(browser);
  await friend.getByRole("button", { name: "React laughing" }).click();
  await expect(host.getByRole("img", { name: "Ben reacted laughing" })).toBeVisible();
  await expect(friend.getByRole("img", { name: "Ben reacted laughing" })).toBeVisible();
  // One at a time: the buttons wait a moment.
  await expect(friend.getByRole("button", { name: "React party" })).toBeDisabled();
});

test("the host's pause stops everyone's game", async ({ browser }) => {
  const { host, friend } = await startThree(browser);
  await host.getByRole("button", { name: "Pause" }).click();
  const paused = friend.getByRole("dialog", { name: "Paused" });
  await expect(paused).toBeVisible();
  await expect(paused.getByText("The player who created the game has paused it.")).toBeVisible();
  await expect(paused.getByRole("button", { name: "Resume" })).toHaveCount(0);
  await host.getByRole("dialog", { name: "Paused" }).getByRole("button", { name: "Resume" }).click();
  await expect(paused).toBeHidden();
});

test("when a turn runs out, a computer player moves for that person", async ({ browser }) => {
  const { host } = await startThree(browser);
  // No one moves. Every page shows every seat, so the host's page shows the clock counting
  // down, then a move made for someone.
  await expect(host.locator(".clock")).toBeVisible();
  await expect(host.locator(".played-for").first()).toBeVisible({ timeout: 15_000 });
});

test("a reloaded page gets its seat back", async ({ browser }) => {
  const { host, friend } = await startThree(browser);
  const cards = await friend.getByLabel("Your cards").locator(".card").count();
  await friend.reload();
  await expect(friend.getByText(/^Hand \d+$/)).toBeVisible();
  await expect(friend.getByLabel("Your cards").locator(".card")).toHaveCount(cards);
  await expect(host.locator(".player.away")).toHaveCount(0);
});

test("a player who leaves shows as away, and the game goes on", async ({ browser }) => {
  const { host, friend } = await startThree(browser);
  await friend.getByRole("button", { name: "Leave" }).click();
  await expect(friend.getByLabel("Your name")).toBeVisible();
  await expect(host.locator(".player.away")).toHaveCount(1);
  await expect(host.locator(".player.away")).toContainText("Ben");
});

test("Copy link copies the game's link", async ({ browser }) => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const host = await context.newPage();
  await host.goto("/");
  await host.getByLabel("Your name").fill("Ana");
  const code = await createGame(host);
  await host.getByRole("button", { name: "Copy link" }).click();
  await expect(host.getByRole("status")).toHaveText("Link copied. Paste it into a message.");
  expect(await host.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/\\?room=${code}$`));
});
