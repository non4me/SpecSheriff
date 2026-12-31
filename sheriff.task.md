# The reviewer judges a whole task on a push

## What is to be solved

The independent reviewer judges each commit on its own. Nobody judges whether the commits of a task together accomplish the task. A rule that each step implements only in part, or two steps that contradict each other, can therefore reach the remote repository unnoticed.

## Why

Only a push that sends the last commit of a task shows everything that the task was to achieve and everything that it achieved. In a trial on three finished tasks, the review of a whole task found three real problems that the reviews of the commits had missed.

## Steps

- [x] **The commits of a task are found in the history.** The SpecSheriff tools find the commits of a finished task from the history of the task file, even if the task was continued after its file had been deleted.
  Rules: §s-kmy56vbupvjbqtc
  Takes into account: §s-rrgwyrexcb2schp, §s-x29efvyv77tv3qc, §s-zrk74kau78qxh83, §s-7yxhhxff68hbedh, §s-zefk589ykh37b8u, §s-4uatwmdqxdvef94
- [x] **A push that finishes a task is reviewed.** The pre-push hook finds each task whose last commit the push sends, and runs `sheriff review` for it before the tests. The reviewer judges whether the task is accomplished. The push is refused if the reviewer refuses a task, and the refusal is added to the log.
  Rules: §s-m4h279nbaqkpa3t, §s-4uatwmdqxdvef94, §s-ys53mz68fgm9drv, §s-epaw9sgyaajzn8g, §s-94k7b6r5kf65udf, §s-3bupkra3tg7wd6c, §s-477gtdrkw34dzxw, §s-f5rz6b7dhxejjts, §s-6xq3kzr8wfm2n7p, §s-8a5eyy5n5hnsgrs, §s-b6qdtghnyha3fhk, §s-exg7j42k5uw7y8f, §s-xr5xxa9cxf2mq5u, §s-68ds99w8wd67aae, §s-avvnasjhsfkgajh, §s-wgedv32rdaqca9k, §s-u2n5hwwqkb6zk4z, §s-33ayhgzqvqcf8qu
  Takes into account: §s-5j9s5dstbawdd69, §s-jau82aq9juv9zzh, §s-kmy56vbupvjbqtc, §s-pcnyfp7gev7syax, §s-dp76x2zfcrk6a9j, §s-qdnarhfm5gc273w, §s-p29yawkkkgk7kxb, §s-tnz9zgqx8c629a7, §s-3wh8uhgn9jr2k74, §s-9rbcbua7cex8uty, §s-c6bhrnzh25g6ue9, §s-m2r2ecxq6kauuaj
- [x] **Two defects that the review of an already finished task found are fixed.** If git cannot copy the project's files for the reviewer, `sheriff review` no longer says that a reviewer ran at the user's expense. A test checks that the reviewer is given something from the project's sessions only for a request for approval that names the case of an owner's decision.
  Rules: §s-94k7b6r5kf65udf, §s-tnz9zgqx8c629a7, §s-nyh9yk22ba6g77q
  Takes into account: §s-vp24dqydygztqbt, §s-3bupkra3tg7wd6c
- [x] **A task that was refused before is judged only on its findings and on what has changed since.** `sheriff review` finds the earlier refusal in the log. The reviewer then judges whether each finding of that refusal has been resolved, and judges the changes made since the refused push.
  Rules: §s-jveggrtm8vebprw, §s-7sawgstferpc5ja
  Takes into account: §s-ha5knz6fw2kcemj, §s-33ayhgzqvqcf8qu, §s-kmy56vbupvjbqtc, §s-3bupkra3tg7wd6c, §s-4uatwmdqxdvef94
- [x] **The reviewer is never given only a part of the changes without anyone noticing.** The reviewer is given all the changes to files that are not generated from the specification, however many generated files there are. If git cannot print a change that the reviewer is to judge, `sheriff review` says that the review cannot be carried out. When the reviewer judges a task that was refused before, it also judges what has changed in the task file since then.
  Rules: §s-94k7b6r5kf65udf, §s-nyh9yk22ba6g77q, §s-jveggrtm8vebprw, §s-7sawgstferpc5ja
  Takes into account: §s-4uatwmdqxdvef94, §s-vp24dqydygztqbt, §s-qyjw8xez6t6adc3, §s-3bupkra3tg7wd6c
- [x] **A commit is refused if git cannot print what it changes.** Until now, the SpecSheriff tools took such a commit for one that changes nothing, so it passed without a review. The reviewer is also given the change to a submodule in the same form whatever the user's git settings say.
  Rules: §s-94k7b6r5kf65udf, §s-nyh9yk22ba6g77q, §s-7sawgstferpc5ja
  Takes into account: §s-vp24dqydygztqbt, §s-jveggrtm8vebprw, §s-pcnyfp7gev7syax
- [x] **The reviewer is given a change to a submodule even if the user has set git to hide such changes.** On a commit, the reviewer is given this change even if the commit changes nothing else.
  Rules: §s-nyh9yk22ba6g77q, §s-7sawgstferpc5ja
  Takes into account: §s-vp24dqydygztqbt, §s-jveggrtm8vebprw
