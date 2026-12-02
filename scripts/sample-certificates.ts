import { writeFile } from "node:fs/promises";
import { generateCertificates } from "../src/lib/certificates/pdf";
import { certificateEntries } from "../src/lib/certificates/entries";
import { fixtureCategory, fixtureEvent } from "../src/lib/certificates/fixtures";

async function main() {
  const entries = certificateEntries([fixtureCategory]);
  entries.push({ place: 3, name: "", club: "", category: fixtureCategory.label });
  await writeFile("tmp-sample-certificates.pdf", await generateCertificates(fixtureEvent, entries));
}
void main();
