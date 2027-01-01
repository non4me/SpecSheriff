# Code changed outside a task causes a warning or a refusal

## What is to be solved

Code that belongs to no step of a task can get into a project without anyone noticing. A person who commits such code is only warned, even while the specification's `strict` flag is on. Nothing checks a commit that was made on a machine without the git hooks, either when it is merged or when it is pushed.

## Why

The owners of a project that has turned the `strict` flag on want every change to the code to follow the same course: a rule, a task, the tests and then the code. In any other project, whoever merges or pushes code that did not follow this course needs to learn of it before the code goes further.

## Steps

- [x] **A commit that changes the code and marks no step is found on a commit, on a merge commit and on a push.** On a commit, `sheriff commit-message` refuses such a commit by a person too while the `strict` flag is on. On a merge commit, it judges the merged commits instead. On a push, the pre-push hook judges the commits that no remote-tracking branch contains, after it has compared the working tree with the pushed commits and before the reviews of tasks and the tests. Each past commit is judged by the settings, the specification and the task file as that commit leaves them. The merge or the push is refused, or whoever makes it gets one warning for all the commits that are found.
  Rules: §s-xa55sq7xg3e3rvp, §s-bgbj96w9bsupxqd, §s-ytrb9nt89v5794k, §s-477gtdrkw34dzxw, §s-epaw9sgyaajzn8g, §s-jau82aq9juv9zzh
  Takes into account: §s-q3pfzyaxvpr2zj2, §s-d3nkw9b6mn98vuw, §s-fhm9dj8sze74tkv, §s-7yxhhxff68hbedh, §s-rrgwyrexcb2schp, §s-zrk74kau78qxh83, §s-hheus6f395ynqvc, §s-2x58az67bm6cxq2, §s-qyjw8xez6t6adc3, §s-8a5eyy5n5hnsgrs, §s-3bupkra3tg7wd6c, §s-b6qdtghnyha3fhk, §s-pcnyfp7gev7syax
- [x] **After a git hook has refused a merge commit, `git merge --abort` works.** The checks of the pre-commit hook and the commit-msg hook run in a separate copy of the files, but with the repository's own index. Git then records in that index the timestamps of the files in the copy. Right after a refusal, `git merge --abort` therefore treats every file as changed and fails. The checks get a copy of the index instead.
  Rules: §s-npnmwyt6s3gypwe
  Takes into account: §s-477gtdrkw34dzxw, §s-pcnyfp7gev7syax, §s-n4m5zvh96yb299p, §s-6xq3kzr8wfm2n7p
- [x] **The rules on turning the `strict` flag on and on approving the specification have a test for each requirement.** The wording of both rules now leaves out the check on the steps of a task, which never refuses a commit that changes nothing. What `sheriff settings` does stays the same. The tests that these rules lack are written.
  Rules: §s-nxgkp988mej79eg, §s-m59dqwkw2e96wne
  Takes into account: §s-xa55sq7xg3e3rvp, §s-chsfpkgpmfk4fft, §s-weuyx98r7c923ab, §s-7pk89t8z6wymmj9, §s-6xq3kzr8wfm2n7p
- [x] **An edit to the text of any token counts as a change to the code.** Some tokens have other tokens inside them. Examples are the number `2px`, which has its unit inside it, and a Python string with an escape sequence. The SpecSheriff tools leave the rest of the text of such a token out of the syntax tree when they compare two versions of the code. An edit from `2px` to `3px` therefore counts as no change, and no check would catch a commit that makes such an edit outside a task. The comparison now includes all the text of each token.
  Rules: §s-u6mj5yv8ngnz79v
  Takes into account: §s-9j2mmnuuwmx5ksn, §s-2x58az67bm6cxq2, §s-33fw3ga4ctd94dq, §s-kgbzk2ph9e6jfb4, §s-bgbj96w9bsupxqd
- [x] **The rules on a commit's message, on what lags behind a rule and on marking a step have a test for each requirement.** Their wording no longer says that each merged commit was checked when it was made. The tests that these rules lack are written. One of them finds a defect. To find the tests and the code that lag behind a rule, `sheriff commit-message` compares a merge commit only with its first parent. It therefore refuses the merge of a branch on which a commit rightly changed only a test of a rule. The comparison now covers every parent, one test and one symbol at a time. The check on the nodes that the message must name uses the same comparison instead of one of its own. The check on what lags behind a rule no longer covers a rule in a file that the repository does not keep. That check also no longer counts the project's own tools as code. Both checks compare a commit that `git commit --amend` makes with the parents of the commit that it replaces.
  Rules: §s-qqs2svksmjct753, §s-txbwsthdqhvyzd2, §s-7yxhhxff68hbedh
  Takes into account: §s-ytrb9nt89v5794k, §s-7gab4ptjt2khfr5, §s-2x58az67bm6cxq2, §s-kgbzk2ph9e6jfb4, §s-6fw72j65jkqrfpf, §s-ddd2e96uke4y83j, §s-zrk74kau78qxh83
