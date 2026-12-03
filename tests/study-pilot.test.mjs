import assert from "node:assert/strict";
import test from "node:test";
import { studyPilot } from "../lib/study-pilot.ts";

test("the private study pilot has three practice levels for each of twelve objectives", () => {
  assert.equal(studyPilot.length, 36);
  assert.equal(new Set(studyPilot.map(sheet => sheet.id)).size, 36);
  const skills = Map.groupBy(studyPilot, sheet => sheet.skill);
  assert.equal(skills.size, 12);
  for (const editions of skills.values()) {
    assert.deepEqual(editions.map(sheet => sheet.level), [
      "Supported practice", "Independent practice", "Challenge and revision",
    ]);
    for (const sheet of editions) {
      assert.match(sheet.id, /^[a-z0-9-]+$/);
      assert.equal(new Set(sheet.questions).size, 5, sheet.title);
      assert.equal(sheet.questions.length, sheet.answers.length, sheet.title);
      assert.ok(sheet.questions.every(question => question.trim()));
      assert.ok(sheet.answers.every(answer => answer.trim()));
    }
  }
  for (const subject of ["Mathematics", "English", "Science", "Urdu"]) {
    assert.equal(studyPilot.filter(sheet => sheet.subject === subject).length, 9, subject);
  }
});

test("Urdu pilot keeps the approved sight words in their original sequence", () => {
  const sheets = studyPilot.filter(sheet => sheet.language === "ur");
  assert.equal(sheets.length, 9);
  for (const sheet of sheets) {
    assert.ok(sheet.questions.concat(sheet.answers).every(text => /\p{Script=Arabic}/u.test(text)));
  }
  assert.deepEqual(sheets.filter(sheet => sheet.level === "Supported practice").map(sheet => sheet.answers), [
    ["بڑا", "بری", "برا", "اچھی", "اچھا"],
    ["آگے", "نیچے", "اوپر", "زیادہ", "کم"],
    ["بارش", "بادل", "ہوا", "سورج", "تارا"],
  ]);
});
