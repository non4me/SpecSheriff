# The task file

## What is to be solved

Nothing tells the SpecSheriff tools, or the independent reviewer, what a commit is meant to do. The plan of a change exists only in the agent's session, if anywhere.

## Why

A commit is reviewed against every rule that it touches, although it may carry out only one part of a larger change. Refusals about parts that the commit was never meant to contain cost time. When a session ends unexpectedly, its plan is lost.

## Steps

- [x] **The checks of the task file.** The SpecSheriff tools read the task file, refuse one that is incomplete, and compare each commit with the steps that it marks as done. The commands and the hook that runs when a session starts describe themselves accordingly. The steps for writing tests in the skill `spec` allow for what a task leaves out.
  Rules: §s-rrgwyrexcb2schp, §s-fyr7c22b5mtg26b, §s-dp76x2zfcrk6a9j, §s-qdnarhfm5gc273w, §s-zrk74kau78qxh83, §s-5j9s5dstbawdd69, §s-jau82aq9juv9zzh, §s-ugqjgwud8ycemrm, §s-nvdr83c635bsmhe, §s-bfh5qun4wwrbg5a, §s-xa55sq7xg3e3rvp, §s-epaw9sgyaajzn8g, §s-qzthyh7yqvfhsa2, §s-5qk8uqu57m2ks2w, §s-zefk589ykh37b8u, §s-f5rz6b7dhxejjts, §s-477gtdrkw34dzxw, §s-kbb9uqt5pthmgar, §s-7yxhhxff68hbedh, §s-bgbj96w9bsupxqd, §s-fhm9dj8sze74tkv, §s-x29efvyv77tv3qc, §s-fhn4trt5n7gnzvb, §s-snnrrpjbqmakgcm, §s-86t7hk7gzyxm5vz
- [x] **The skill `spec` has the agent plan a task.** The skill tells the agent when to write the task file, how to divide the work into steps, and when to mark a step and delete the file.
  Rules: §s-yaxfcg6weq6kp24, §s-p7f5g2fv6as7q26, §s-sezkj22xwmrw3mk
