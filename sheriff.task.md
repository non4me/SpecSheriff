# The reviewer of a commit judges the step that the commit carries out

## What is to be solved

On each commit, the independent reviewer judges every rule that the changed code or a changed test is bound to, as a whole. So it refuses a commit whose rule is to be completed by a later step, and it refuses a commit because of gaps in tests that the commit does not touch.

## Why

A task is carried out in steps, and a rule can be implemented by several of them. Another review judges the whole task when it is pushed. What is left for the review of a commit is whether the commit carries out its own step correctly, so that a defect is found before the next step is built on it.

## Steps

- [x] **Each SpecTag that a commit adds or changes is judged on its own.** `sheriff review` shows the reviewer each symbol, each file bound as a whole and each test whose SpecTags the commit adds or changes, and says which of its SpecTags these are. The reviewer judges whether each of them is correct, whether or not the commit marks a step as done. A merge commit is left out.
  Rules: §s-ehb2nfkpwhy98nv, §s-fxu9cgbadvjjcss
  Takes into account: §s-8xw4mgvpexyvw5q, §s-kgbzk2ph9e6jfb4, §s-2x58az67bm6cxq2, §s-5z5gnu7pahr82xp, §s-qyjw8xez6t6adc3, §s-exg7j42k5uw7y8f, §s-68ds99w8wd67aae, §s-2jcmb9xe9d64t2t
- [x] **An agent leaves the tests of a part of a rule to the step that implements this part.** The skill `spec` names a part of a rule that a later step of the same task is to implement as a second exception, beside a part that the task leaves out.
  Rules: §s-snnrrpjbqmakgcm, §s-86t7hk7gzyxm5vz
  Takes into account: §s-sezkj22xwmrw3mk, §s-dp76x2zfcrk6a9j, §s-napfbkb4dv28vg7
- [x] **A commit that marks a step as done is judged by that step.** `sheriff review` gives the reviewer the task file, the step that the commit marks, and the rules and the nodes that this step names. The reviewer judges whether the commit does everything that the step says and nothing else, whether its code does what the rules say, whether it agrees with the earlier steps, and whether the tests check what the commit implements. A commit that marks no step gets no judgement on its code and its tests beyond that on its SpecTags. If `git commit --amend` makes a commit that marks a step, the reviewer is given the change from the parent of the commit that it replaces.
  Rules: §s-m4h279nbaqkpa3t, §s-zn4vrdpnv9bch62, §s-jau82aq9juv9zzh, §s-nyh9yk22ba6g77q, §s-rd9nftptjuz6bwv, §s-swwa85yvjyb4zpf, §s-vp24dqydygztqbt
  Takes into account: §s-7yxhhxff68hbedh, §s-x29efvyv77tv3qc, §s-s2cv5n62qe6zq3g, §s-2x58az67bm6cxq2, §s-exg7j42k5uw7y8f, §s-7vpsdsy8dpqdy6r, §s-kgqxg4gunzynwsv, §s-4bwa4zepd4nwcv8, §s-94k7b6r5kf65udf
- [ ] **A step that was refused before is judged only on its findings and on what has changed since.** The log holds the title of the step, the parent of the refused commit and the tree of its files. `sheriff review` finds the earlier refusal by them. The reviewer then judges whether each finding has been resolved, and judges the changes made since the refusal.
  Rules: §s-jveggrtm8vebprw, §s-33ayhgzqvqcf8qu, §s-syq7zumxwe573jt
  Takes into account: §s-ha5knz6fw2kcemj, §s-7sawgstferpc5ja, §s-vp24dqydygztqbt, §s-kgqxg4gunzynwsv, §s-7yxhhxff68hbedh
