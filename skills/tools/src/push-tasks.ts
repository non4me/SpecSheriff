// The script that the pre-push hook runs to find the tasks that a push finishes (s-3bupkra3tg7wd6c). Its arguments are the commits that
// the refs created or updated by the push point to, in the order in which git passes these refs to the hook. For each task, it prints a
// line with the task's last commit and the commit whose files the reviewer judges.
import { finishedTasks } from "./task.ts";

for (const { last, judged } of finishedTasks(process.cwd(), process.argv.slice(2))) process.stdout.write(`${last} ${judged}\n`);
