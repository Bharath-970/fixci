import * as core from "@actions/core";
import * as github from "@actions/github";
import { explain } from "../core/pipeline.js";
import type { ExplainerMode } from "../core/types.js";

const COMMENT_MARKER = "<!-- fixci -->";

async function fetchFailedJobLogs(
  octokit: ReturnType<typeof github.getOctokit>,
  owner: string,
  repo: string,
  runId: number,
): Promise<string> {
  const { data: jobs } = await octokit.rest.actions.listJobsForWorkflowRun({
    owner,
    repo,
    run_id: runId,
    filter: "latest",
  });

  const failedJobs = jobs.jobs.filter((j) => j.conclusion === "failure");

  if (failedJobs.length === 0) {
    throw new Error("No failed jobs found in this workflow run");
  }

  const logs: string[] = [];

  for (const job of failedJobs) {
    try {
      const { data } = await octokit.rest.actions.downloadJobLogsForWorkflowRun(
        { owner, repo, job_id: job.id },
      );
      logs.push(`=== Job: ${job.name} ===\n${data as string}`);
    } catch {
      core.warning(`Could not download logs for job: ${job.name}`);
    }
  }

  if (logs.length === 0) {
    throw new Error("Could not download any job logs");
  }

  return logs.join("\n\n");
}

async function findPRNumber(
  octokit: ReturnType<typeof github.getOctokit>,
  owner: string,
  repo: string,
): Promise<number | null> {
  // Direct PR context
  if (github.context.payload.pull_request?.number) {
    return github.context.payload.pull_request.number;
  }

  // Try to find PR by head branch (workflow_run context)
  const branch =
    github.context.payload.workflow_run?.head_branch ??
    github.context.ref?.replace("refs/heads/", "");

  if (!branch || branch === "main" || branch === "master") return null;

  try {
    const { data: prs } = await octokit.rest.pulls.list({
      owner,
      repo,
      head: `${owner}:${branch}`,
      state: "open",
      per_page: 1,
    });
    return prs[0]?.number ?? null;
  } catch {
    return null;
  }
}

async function postOrUpdateComment(
  octokit: ReturnType<typeof github.getOctokit>,
  owner: string,
  repo: string,
  prNumber: number,
  body: string,
): Promise<void> {
  const markedBody = `${COMMENT_MARKER}\n\n${body}`;

  // Robust multi-page search for existing comment
  let existingCommentId: number | undefined;
  
  for (let page = 1; page <= 3; page++) {
    const { data: comments } = await octokit.rest.issues.listComments({
      owner,
      repo,
      issue_number: prNumber,
      per_page: 100,
      page,
    });
    
    const found = comments.find((c) => c.body?.includes(COMMENT_MARKER));
    if (found) {
      existingCommentId = found.id;
      break;
    }
    if (comments.length < 100) break;
  }

  if (existingCommentId) {
    await octokit.rest.issues.updateComment({
      owner,
      repo,
      comment_id: existingCommentId,
      body: markedBody,
    });
    core.info(`Updated existing comment #${existingCommentId}`);
  } else {
    await octokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: prNumber,
      body: markedBody,
    });
    core.info("Created new PR comment");
  }
}

async function run(): Promise<void> {
  try {
    const provider = (core.getInput("provider") || "anthropic") as AIProvider;
    const apiKey = core.getInput(`${provider}-api-key`) || core.getInput("anthropic-api-key") || undefined;
    const githubToken = core.getInput("github-token", { required: true });
    const mode = (core.getInput("mode") || "hybrid") as ExplainerMode;
    const model = core.getInput("model") || undefined;
    const maxLines = parseInt(core.getInput("max-lines") || "8", 10);

    const octokit = github.getOctokit(githubToken);
    const { owner, repo } = github.context.repo;

    // Detect environment in CI
    const monorepo = core.getInput("monorepo") === "true" || undefined;

    // Determine run ID
    const runId =
      github.context.payload.workflow_run?.id ?? github.context.runId;

    core.info(`Fetching logs for run ${runId} (Provider: ${provider})...`);

    const rawLogs = await fetchFailedJobLogs(octokit, owner, repo, runId);

    core.info("Analyzing failure...");

    const result = await explain(rawLogs, {
      apiKey,
      provider,
      model,
      mode,
      maxLines,
      environment: {
        nodeVersion: process.version,
        os: process.platform,
        monorepo,
      },
    });

    // Always write to job summary
    core.summary.addRaw(result.markdown);
    await core.summary.write();

    // Try to post PR comment
    const prNumber = await findPRNumber(octokit, owner, repo);
    if (prNumber) {
      await postOrUpdateComment(
        octokit,
        owner,
        repo,
        prNumber,
        result.markdown,
      );
    } else {
      core.info("No PR found — result written to job summary only");
    }

    // Set outputs
    core.setOutput("explanation", result.terminal);
    core.setOutput("markdown", result.markdown);
  } catch (error) {
    // Never fail CI
    const msg = error instanceof Error ? error.message : "Unknown error";
    core.warning(`fixci encountered an error: ${msg}`);
    core.summary.addRaw(
      `### ❌ fixci Error\n\nCould not analyze failure: ${msg}\n\n---\n*Generated by fixci*`,
    );
    await core.summary.write();
  }
}

run();
