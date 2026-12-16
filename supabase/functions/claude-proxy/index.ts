// Deploy this retirement response only at the coordinated beta cutover.
// Never leave a second, client-metered path to the provider in production.
Deno.serve(() => Response.json({ error: 'Update GritOS to continue using cloud coaching' }, { status: 426 }))
