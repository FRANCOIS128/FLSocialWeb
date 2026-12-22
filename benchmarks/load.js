import http from "k6/http";
import { check, fail } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const scenario = __ENV.CASE;
const origin = "http://host.docker.internal:59090";
const api = origin + "/api/v1";
const duration = new Trend("operation_ms", true);
const operations = new Counter("operations");
const errors = new Rate("operation_errors");

export const options = {
  vus: 4,
  duration: "15s",
  maxRedirects: 0,
  summaryTrendStats: ["avg", "min", "p(50)", "p(95)", "p(99)", "max"],
  thresholds: { operation_errors: ["rate==0"] },
};

export function setup() {
  if (["v1", "feed", "profile", "comments"].includes(scenario)) return {};
  const login = http.post(
    api + "/auth/login",
    JSON.stringify({ username: "tester_1", password: "synthetic-load-only" }),
    { headers: { "Content-Type": "application/json", "X-FLsocial": "1" } },
  );
  if (login.status !== 200 || !login.json("accessToken")) fail("Login failed");
  return { Authorization: "Bearer " + login.json("accessToken") };
}

export default function (headers) {
  const mix = ["feed", "following", "profile", "comments", "like", "feed", "following", "create", "comments", "like"];
  const op = scenario === "mixed" ? mix[__ITER % mix.length] : scenario;
  const params = { headers: { ...headers, "Content-Type": "application/json" } };
  let response;
  let good;
  switch (op) {
    case "v1":
      response = http.get(origin + "/api/posts");
      good = response.status === 200 && response.json("posts").length === 50;
      break;
    case "feed":
    case "following":
      response = http.get(api + "/posts?limit=50&feed=" + (op === "feed" ? "global" : op), params);
      good = response.status === 200 && response.json("items").length === 50;
      break;
    case "profile":
      response = http.get(api + "/users/user_1", params);
      good = response.status === 200 && response.json("username") === "tester_1";
      break;
    case "comments":
      response = http.get(api + "/posts/post_100000/comments?limit=50", params);
      good = response.status === 200 && response.json("items").length === 50;
      break;
    case "create":
      response = http.post(api + "/posts", JSON.stringify({ content: "Synthetic load " + __VU + "/" + __ITER }), params);
      good = response.status === 201 && response.json("author.id") === "user_1";
      break;
    case "like": {
      const url = api + "/posts/post_" + (99990 + __VU) + "/like";
      response = __ITER % 2 === 0 ? http.put(url, null, params) : http.del(url, null, params);
      good = response.status === 200 && response.json("likedByMe") === (__ITER % 2 === 0);
      break;
    }
    default:
      fail("Unknown workload");
  }
  duration.add(response.timings.duration);
  errors.add(!good);
  operations.add(1);
  check(response, { [op]: () => good });
}
