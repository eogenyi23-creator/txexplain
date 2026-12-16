# Security

## Scope

`txexplain` is a read-only analysis tool. It decodes and explains transaction XDR and RPC responses. It does not sign transactions, hold private keys, or submit anything to the network.

## Reporting a vulnerability

If you find a security issue — for example, a way to make the library crash or produce a misleading explanation that could cause a user to sign something they did not intend to — please open a GitHub issue marked `[security]`.

## Secret handling

Never put private keys, mnemonics, or API secrets in source code or commit them. The `.gitignore` excludes `.env`. An `.env.example` file shows the variables the CLI reads.
