# Looking up a block

Use the project's configured Pragma tools when available. Check the installed
CLI's help for flags and the current dataset. A practical search is

```sh
pragma tier list
pragma block lookup --tier all Button
pragma implementation libraries
pragma implementation list --search Button
```

Search across tiers to disambiguate names, then check availability in the
product's own tier and ancestors. Record the exact IRI when names collide.
`pragma graph inspect <IRI>` can resolve the specific resource. For a partial
match inspect usage, guidelines, property constraints, modifier families,
variants, inheritance and the parent of any subcomponent. Check whether it
can stand alone. A pattern can describe a whole interaction assembled from
several controls.

Compare the documentation stage and any rejection or triage notes with the
implementation's actual platform, package version and source. A React export
cannot establish that a Lit implementation ships. Record the missing piece
instead of guessing from a nearby package.
