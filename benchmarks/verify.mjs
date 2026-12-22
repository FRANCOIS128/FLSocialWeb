import assert from "node:assert/strict";

const old = process.argv[2] === "v1";
const path = old ? "/api/posts" : "/api/v1/posts?limit=50&feed=global";
const response = await fetch("http://127.0.0.1:59090" + path, { redirect: "error" });
assert.equal(response.status, 200);
const result = await response.json();
const posts = old ? result.posts : result.items;
assert.equal(posts.length, 50);
posts.forEach((post, index) => {
  const number = 100000 - index;
  assert.equal(post.id, "post_" + number);
  assert.equal(post.author.id, "user_" + ((number * 7297) % 10000 + 1));
  assert.equal(post.likeCount, 5);
  assert.equal(post.likedByMe, false);
  if (!old) {
    assert.equal(post.bookmarkedByMe, false);
    assert.equal(post.commentCount, 100);
  }
});
console.log("Verified all 50 post IDs, authors and counts on " + path);
