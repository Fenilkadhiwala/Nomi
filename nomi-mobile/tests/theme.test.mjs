import { test } from "node:test";
import assert from "node:assert/strict";
import { palettes, resolveScheme, themePreference } from "../src/theme.ts";

test("fresh install and unknown preferences follow the current system theme", () => {
  for (const stored of [undefined, null, "", "system", "invalid"]) {
    const mode = themePreference(stored);
    assert.equal(mode, "system");
    assert.equal(resolveScheme(mode, "dark"), "dark");
    assert.equal(resolveScheme(mode, "light"), "light");
    assert.equal(resolveScheme(mode, null), "light");
  }
});

test("explicit white and dark modes override changes to the device theme", () => {
  for (const device of ["dark", "light", null]) {
    assert.equal(resolveScheme(themePreference("white"), device), "light");
    assert.equal(resolveScheme(themePreference("dark"), device), "dark");
  }
});

function luminance(hex) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((pair) => {
      const v = parseInt(pair, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

for (const [name, c] of Object.entries(palettes)) {
  test(name + " text on buttons, chat, cards and fields stays readable", () => {
    for (const [text, backgrounds] of [
      ["ink", ["paper", "surface", "incoming", "muted", "selected", "tint"]],
      ["sub", ["paper", "surface", "muted"]],
      ["onAction", ["action"]],
      ["onOutgoing", ["outgoing"]],
      ["blue", ["tint", "surface", "paper"]],
      ["red", ["danger", "surface", "paper"]],
    ]) {
      for (const background of backgrounds) {
        const a = luminance(c[text]),
          b = luminance(c[background]);
        const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        assert.ok(
          contrast >= 4.5,
          text + " on " + background + " is " + contrast,
        );
      }
    }
  });
}
