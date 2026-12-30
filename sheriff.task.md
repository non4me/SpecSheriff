# The reviewer of a commit opens the code and the tests itself

## What is to be solved

`sheriff review` gives the reviewer of a commit every test and all the code in one text that it composes. For a large commit, that text is far longer than what the reviewer needs to read. A test that is bound to several rules is given in full under each of them. When the text is too long for the model, the refusal does not say which part of it is too long.

## Why

The reviewer cannot look at the tests and the code in their original form, or at any file that `sheriff review` did not choose for it. In a trial on one large commit, a reviewer that opened the files itself read less than half as many new tokens and cost half as much.

## Steps

- [x] **The refusal names what the reviewer was given.** When the runner ends with an error, the refusal or the warning of `sheriff review` names each part of what the reviewer was given, with its length.
  Rules: §s-vp24dqydygztqbt
  Takes into account: §s-94k7b6r5kf65udf, §s-68ds99w8wd67aae, §s-7vpsdsy8dpqdy6r
- [ ] **The reviewer opens the files itself.** `sheriff review` copies the files that git tracks into the runner's working directory. With the runners `claude`, `gemini` and `qwen`, and with `codex` if its sandbox passes a check, the reviewer opens the files there. With any other runner, the reviewer is given each test and each piece of code in full only once.
  Rules: §s-nyh9yk22ba6g77q, §s-m4h279nbaqkpa3t, §s-exg7j42k5uw7y8f, §s-rd9nftptjuz6bwv, §s-swwa85yvjyb4zpf, §s-kgqxg4gunzynwsv, §s-7vpsdsy8dpqdy6r, §s-avvnasjhsfkgajh, §s-3wh8uhgn9jr2k74, §s-u2n5hwwqkb6zk4z, §s-c6bhrnzh25g6ue9, §s-m2r2ecxq6kauuaj
  Takes into account: §s-vp24dqydygztqbt, §s-xr5xxa9cxf2mq5u, §s-68ds99w8wd67aae, §s-tnz9zgqx8c629a7, §s-9rbcbua7cex8uty
