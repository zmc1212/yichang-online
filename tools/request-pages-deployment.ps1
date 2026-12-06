$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

$branch = 'pages-deploy'
$workflow = 'pages-deploy.yml'
$publisherCommit = (git -C publisher rev-parse HEAD).Trim()
git -C state fetch --quiet --no-tags origin $publisherCommit
$tree = (git -C state rev-parse "$publisherCommit^{tree}").Trim()
$target = "refs/heads/$branch"
$previous = git -C state ls-remote --heads origin $target
if ($previous) {
    git -C state fetch --quiet --no-tags origin $target
    $parent = (git -C state rev-parse FETCH_HEAD).Trim()
} else {
    $parent = $publisherCommit
}

git -C state config user.name 'github-actions[bot]'
git -C state config user.email '41898282+github-actions[bot]@users.noreply.github.com'
$commit = (git -C state commit-tree $tree -p $parent -m "Pages deployment $env:GITHUB_RUN_ID/$env:GITHUB_RUN_ATTEMPT").Trim()
# The Pages environment authorizes release tags. Keep the build branch separate
# from the tag used to deploy the verified artifact.
$tag = "campus-deploy-$env:GITHUB_RUN_ID-$env:GITHUB_RUN_ATTEMPT"
git -C state push --quiet --atomic origin "${commit}:$target" "${commit}:refs/tags/$tag"

$manifest = (Get-FileHash -LiteralPath site/current.json -Algorithm SHA256).Hash.ToLowerInvariant()
$repo = $env:GITHUB_REPOSITORY
gh workflow run $workflow --repo $repo --ref $tag -f "source_run=$env:GITHUB_RUN_ID" -f "manifest_sha=$manifest"

$deadline = (Get-Date).AddMinutes(2)
do {
    $id = gh run list --repo $repo --workflow $workflow --commit $commit --limit 1 --json databaseId --jq '.[0].databaseId // empty'
    if ($id) { break }
    Start-Sleep -Seconds 4
} until ((Get-Date) -ge $deadline)
if (-not $id) { throw "Cannot locate Pages deployment for $commit" }
gh run watch $id --repo $repo --interval 5 --exit-status
$url = gh api "repos/$repo/pages" --jq .html_url
"page_url=$url" >> $env:GITHUB_OUTPUT
