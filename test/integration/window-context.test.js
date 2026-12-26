const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("invert-colors window status", () => {
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("status-bar");
    lumine.config.set("invert-colors.statusIcon", true);
    await lumine.packages.activatePackage("invert-colors");
  });
  afterEach(async () => {
    await lumine.workspace.discardEditorWindows();
  });
  it("keeps global controls in main while applying inversion to every window", async () => {
    const main = lumine.workspace.getMainWindow();
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    assert.equal(main.getElement().querySelectorAll(".invert-colors-status").length, 1);
    assert.equal(extra.getElement().querySelector(".invert-colors-status"), null);
    lumine.commands.dispatch(extra.getElement(), "invert-colors:workspace");
    assert.equal(lumine.config.get("invert-colors.workspaceState"), true);
    assert.equal(main.getDocument().body.classList.contains("invert-colors-workspace"), true);
    assert.equal(extra.getDocument().body.classList.contains("invert-colors-workspace"), true);
    const future = await lumine.workspace.openEditorWindow({ show: false });
    assert.equal(future.getElement().querySelector(".invert-colors-status"), null);
    assert.equal(future.getDocument().body.classList.contains("invert-colors-workspace"), true);
    main.getElement().querySelector(".invert-colors-status").click();
    assert.equal(lumine.config.get("invert-colors.workspaceState"), false);
    for (const window of lumine.workspace.getWindows())
      assert.equal(window.getDocument().body.classList.contains("invert-colors-workspace"), false);
    await lumine.packages.deactivatePackage("invert-colors");
    for (const window of lumine.workspace.getWindows())
      assert.equal(window.getElement().querySelector(".invert-colors-status"), null);
    assert.notEqual(extra.getElement().querySelector("status-bar"), null);
  });
});
