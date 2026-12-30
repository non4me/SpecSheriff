# The rules that an agent needs for its work

## What is to be solved

Before any work, an agent is told to read all the guidelines that the project follows, whatever the work is. It chooses for itself what else to read of the project's specification, and nothing records that choice.

## Why

In a project with many rules of its own, half of the sessions received only a part of the guidelines. In a trial, agents that read only the rules that their work needed did equally good work, and their sessions cost 40 percent less than those of agents that read all the guidelines. A choice that is not recorded is lost when a session ends, and no reviewer can see it.

## Steps

- [x] **A step names the nodes that it takes into account.** Each step of the task file has a line that cites these nodes. `sheriff binding` refuses a step whose line is missing or says nothing.
  Rules: §s-s2cv5n62qe6zq3g, §s-fyr7c22b5mtg26b, §s-x29efvyv77tv3qc, §s-kbb9uqt5pthmgar
  Takes into account: §s-rrgwyrexcb2schp, §s-ugqjgwud8ycemrm, §s-qdnarhfm5gc273w, §s-7yxhhxff68hbedh, §s-m8nmfsxkcfu7cjp
- [x] **The commands that print what an agent reads before its work.** `sheriff guide` prints only the rules that some work needs, or the nodes whose sids it is given. The new command `sheriff step` prints what a step of the task needs. The commit adds the new rules on these commands to the specification, and their sids to the next line.
  Rules: §s-zxdnncgwhhvp5ys, §s-sq4dnnrap93jkgw, §s-hcqvjvsapkpx69s, §s-e723hhg6yfj8jmb, §s-f5rz6b7dhxejjts, §s-jk8v3srrved7ram, §s-k4nqjr96ux7a5m7, §s-38rzvkxyh2fmj9g, §s-t9j29hppag2nren, §s-s2cv5n62qe6zq3g
  Takes into account: §s-2dhbqy43tcm6qj2, §s-ce24ynwabt5yx8h, §s-eferktypcj7njt5, §s-w4dgedsxjrq9fdh, §s-5fewsp22mmdz7y6, §s-x29efvyv77tv3qc, §s-rp46jyt787c6ka5
- [x] **The MCP server offers the same.** The tool `guide` accepts the kinds of work or the sids of nodes, and the server tells an agent when to pass them.
  Rules: §s-5ck7pr66axygaue, §s-kwen5ekfv9hwzev
  Takes into account: §s-j8gy5s39ch8xu2v, §s-sy7wbwzt98jp2zt
- [x] **Each shared rule says which work needs it.** Every rule of the SpecSheriff guidelines and of their extensions is given its kinds of work, and the npm package passes them on to each project.
  Rules: §s-ja2ktbsdvk7svbx
  Takes into account: §s-eferktypcj7njt5, §s-fx3fej4vcdsuyxu, §s-5fewsp22mmdz7y6
- [x] **The skill `spec` has the agent read what its work needs.** The skill names the kinds of work, and has the agent run the new commands before its work, before each step of a task, and again after its context has been compacted.
  Rules: §s-napfbkb4dv28vg7, §s-yaxfcg6weq6kp24, §s-p83tx24zu8tydw6, §s-s2cv5n62qe6zq3g
  Takes into account: §s-bsya3febm6u64ab, §s-p7f5g2fv6as7q26, §s-sy7wbwzt98jp2zt, §s-w5y62j9zkt6u9a9
