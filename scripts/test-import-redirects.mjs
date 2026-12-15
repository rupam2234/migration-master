// Behavioural checks for the old-path calculation.
//
// A redirect is only worth creating if it points at the path the old site
// actually served. These checks cover the cases where that is not obvious: a
// WordPress install in a subdirectory, a permalink with a query string, a
// record with no permalink at all, and the site root.
//
// Run with:  node --experimental-strip-types scripts/test-import-redirects.mjs
import { sourcePathFor } from "../src/lib/import-redirects.ts";

let failures = 0;
let checks = 0;
const ok = (label, condition, detail) => {
  checks += 1;
  if (condition) {
    console.log(`  ok    ${label}`);
    return;
  }
  failures += 1;
  console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
};

console.log("the path the old site served");
{
  ok(
    "a permalink becomes its path",
    sourcePathFor(
      { sourceUrl: "https://old.example.com/hello-world/" },
      "https://old.example.com",
    ) === "/hello-world",
  );
  ok(
    "a trailing slash is dropped",
    sourcePathFor(
      { sourceUrl: "https://old.example.com/hello-world/" },
      "https://old.example.com",
    ) === "/hello-world",
  );
  ok(
    "a query string is ignored",
    sourcePathFor(
      { sourceUrl: "https://old.example.com/hello-world/?preview=true" },
      "https://old.example.com",
    ) === "/hello-world",
  );
  ok(
    "a nested path is kept whole",
    sourcePathFor(
      { sourceUrl: "https://old.example.com/2024/05/hello-world/" },
      "https://old.example.com",
    ) === "/2024/05/hello-world",
  );
}

console.log("\na WordPress install in a subdirectory");
{
  // The old site answered on "/hello-world/", not on "/blog/hello-world/", so
  // the prefix is removed — the redirect has to cover the URL people actually
  // used, and that is the one they shared.
  ok(
    "the subdirectory prefix is removed",
    sourcePathFor(
      { sourceUrl: "https://old.example.com/blog/hello-world/" },
      "https://old.example.com/blog",
    ) === "/hello-world",
  );
  ok(
    "a prefix that is not there is left alone",
    sourcePathFor(
      { sourceUrl: "https://old.example.com/blogging/hello-world/" },
      "https://old.example.com/blog",
    ) === "/blogging/hello-world",
  );
}

console.log("\nrecords with no usable path");
{
  ok("no permalink means no path", sourcePathFor({}, "https://old.example.com") === "");
  ok(
    "the site root is not redirectable",
    sourcePathFor(
      { sourceUrl: "https://old.example.com/" },
      "https://old.example.com",
    ) === "",
  );
  ok(
    "a value that is not a URL is ignored",
    sourcePathFor({ sourceUrl: "not a url" }, "https://old.example.com") === "",
  );
  ok(
    "a site url that is not a URL is tolerated",
    sourcePathFor({ sourceUrl: "https://old.example.com/x" }, "nonsense") ===
      "/x",
  );
}

console.log("\nthe path is taken from whichever field the source used");
{
  ok(
    "permalink is accepted",
    sourcePathFor(
      { permalink: "https://old.example.com/a/" },
      "https://old.example.com",
    ) === "/a",
  );
  ok(
    "link is accepted",
    sourcePathFor(
      { link: "https://old.example.com/b/" },
      "https://old.example.com",
    ) === "/b",
  );
}

console.log(
  failures === 0
    ? `\nAll ${checks} checks passed.`
    : `\n${failures} of ${checks} checks FAILED.`,
);
process.exit(failures === 0 ? 0 : 1);
