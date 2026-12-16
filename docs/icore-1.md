**WOODGER INC.**

DRAFT ORGANIZATIONAL STANDARD

# ICORE 1

**Node.js applications — Command-line interfaces — Requirements for architecture, invocation and execution**

**Working Draft 0.1**

| Item | Specification |
| --- | --- |
| Series | ICORE |
| Draft date | 2026-12-16 |
| Review status | For discussion only |
| Approval status | Not approved |
| Effective date | Not set |
| Language | English |
| Supersedes | No previous edition |
| Reference implementation | [icore 4.1.0](https://github.com/Woodger-Inc/icore/tree/4.1.0) |
| Subject of assessment | An application build with a specified entry point, command registry, and terminal configuration |

## Foreword

ICORE 1 proposes a common basis for developing and assessing Node.js command-line applications. It addresses the point at which command selection becomes final, the boundary between the CLI adapter and application operations, and the order in which resources are acquired and released.

The draft draws on the dependency rule of Clean Architecture and on the command-line conventions of POSIX and GNU, as listed in the [Bibliography](#bibliography). [Annex A](#annex-a) compares these conventions with the proposed requirements and identifies the responsibilities of applications using the reference implementation. [Annex B](#annex-b) illustrates the assessment procedure.

This working draft is issued for discussion. The proposed designation is ICORE 1:2026, subject to approval and publication in 2026.

## Contents

| Clause | Subject |
| --- | --- |
| [1](#1-scope) | Scope |
| [2](#2-normative-references) | Normative references |
| [3](#3-terms-and-definitions) | Terms and definitions |
| [4](#4-allocation-of-responsibilities) | Allocation of responsibilities |
| [5](#5-command-registration-and-selection) | Command registration and selection |
| [6](#6-argument-syntax-and-interpretation) | Argument syntax and interpretation |
| [7](#7-help-and-version-information) | Help and version information |
| [8](#8-conditions-and-order-of-execution) | Conditions and order of execution |
| [9](#9-output-delivery-and-failure-handling) | Output delivery and failure handling |
| [10](#10-conformance-assessment) | Conformance assessment |
| [Annex A](#annex-a) | Comparison of requirements (informative) |
| [Annex B](#annex-b) | Reference test cases (informative) |
| [Bibliography](#bibliography) | Supporting publications |

## 1 Scope

<a name="clause-1-1"></a>

### 1.1 Subject matter

This document specifies the procedure for converting command-line arguments into an invocation of an application operation, the requirements governing the direction of software dependencies, and the conditions under which execution of the operation is to be permitted, refused, or terminated.

<a name="clause-1-2"></a>

### 1.2 Limits of application

This document applies to Node.js applications whose entry point accepts an argument vector and dispatches a one-shot command or starts a long-running service. Shell syntax, interactive dialogue, service protocols, and the substance of application operations are outside its scope.

<a name="clause-1-3"></a>

### 1.3 Finality of operation selection

The primary condition of conformance is that **the selection of the operation be final before any resources are acquired for its execution**. The outcome of a connection attempt, the failure of a dependency provider, or the contents of a response from an external system cannot constitute grounds for reinterpreting the command line and selecting a different command within the same invocation.

<a name="clause-1-4"></a>

### 1.4 Scope of a finding of conformance

A finding of conformance applies to the application build identified in the assessment report. Installation of the `icore` package, successful compilation of the application, and successful completion of the library's own test suite are insufficient, individually or collectively, to establish application conformance.

<a name="clause-1-5"></a>

### 1.5 Status of provisions

Clauses [1](#1-scope)–[10](#10-conformance-assessment) apply to assessments conducted under this draft. [Annex A](#annex-a) and [Annex B](#annex-b) are informative. Figures are informative unless expressly designated as normative. In the event of a discrepancy between a figure and a normative provision, the normative provision prevails. Pending approval, the provisions of this document have no effect on the existing contracts of released software versions.

## 2 Normative references

External documents apply only to the extent that this profile expressly incorporates their provisions in substance. Agreement with individual POSIX and GNU provisions does not constitute a claim of full conformance to either document. [Annex A](#annex-a) provides a comparison.

- [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119.html), March 1997, Sections 1, 2 and 5 — the conventions for expressing requirements, prohibitions and permissions in [Clause 3.9](#clause-3-9).
- [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174.html), May 2017, Section 2 — the significance of uppercase for the terms in [Clause 3.9](#clause-3-9).
- [RFC 5234](https://www.rfc-editor.org/rfc/rfc5234.html), January 2008, Sections 2–3 and Appendix B.1 — the ABNF notation and the `ALPHA` and `DIGIT` rules used in [Clause 6.1.1](#clause-6-1-1).

## 3 Terms and definitions

The following terms apply throughout this document.

<a name="clause-3-1"></a>

### 3.1 Core

The software component responsible for route selection, argument parsing, schema validation, and control of the execution sequence.

<a name="clause-3-2"></a>

### 3.2 Bootstrap layer

The outer layer that binds commands to application operations, port implementations, and presentation facilities.

<a name="clause-3-3"></a>

### 3.3 Port

An interface declared by an inner layer through which an application operation or a dependency required by that operation is accessed.

<a name="clause-3-4"></a>

### 3.4 Invocation

A single submission of an argument vector to the entry point under a given application configuration.

<a name="clause-3-5"></a>

### 3.5 Path

A nonempty, ordered sequence of words registered as the canonical name or an alias of a command or service.

<a name="clause-3-6"></a>

### 3.6 Operand

A positional argument remaining after identification of the path, options, option values, and delimiter.

<a name="clause-3-7"></a>

### 3.7 Prepared invocation

The result of successful preparation whose identity the issuing registry can verify.

<a name="clause-3-8"></a>

### 3.8 Execution resource

A dependency acquired for the execution of an operation and requiring release. Examples include a connection, an open file, and a listening socket.

<a name="clause-3-9"></a>

### 3.9 Requirement levels

The term **MUST** denotes a mandatory requirement. **MUST NOT** denotes a prohibition. **MAY** denotes permission. A conditional requirement is subject to assessment whenever its stated condition holds. These terms have the meanings specified in this clause when written in uppercase, following the conventions of [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119.html) and [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174.html).

## 4 Allocation of responsibilities

<a name="clause-4-1"></a>

### 4.1 Direction of dependencies

<a name="clause-4-1-1"></a>

**4.1.1** The bootstrap layer MUST map the external designation of an operation to its input port. The application and domain layers are responsible, within their respective areas of competence, for determining whether the operation is admissible under the domain rules.

<a name="clause-4-1-2"></a>

**4.1.2** The domain layer MUST NOT depend on the application layer. The same prohibition applies to dependencies of either layer on the CLI core, the entry point, presentation facilities, or concrete implementations of external ports. It extends to type-only imports, re-exports, and dependencies through intermediate modules.

<a name="clause-4-1-3"></a>

**4.1.3** The application layer MUST declare its requirements for external dependencies through ports. Implementations of those ports are supplied from outside the application layer. The arrows in [Figure 1](#figure-1) indicate the direction of source code dependencies. The figure specifies no order of function calls.

<a name="figure-1"></a>

<details open>
<summary>Figure 1 — Permitted direction of dependencies</summary>

```text
[Bootstrap] ----> [CLI adapter] ----> [Application] ----> [Domain]
     |                  |                   ^
     |                  v                   |
     |             [CLI core]               |
     +----------> [Infrastructure] ---------+
```

</details>

In the arrangement shown, the bootstrap layer depends on the CLI adapter and the infrastructure. The adapter depends on the CLI core and the application layer. Infrastructure implements ports declared by the application layer, which depends on the domain layer. These source code dependencies follow the [Clean Architecture Dependency Rule](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) as applied in [Clause 4.1.2](#clause-4-1-2) and [Clause 4.1.3](#clause-4-1-3).

<a name="clause-4-2"></a>

### 4.2 Application operation boundary

<a name="clause-4-2-1"></a>

**4.2.1** The CLI adapter MUST construct the request in the terms defined by the input port. It MUST NOT pass the `argv` vector, a command descriptor, a prepared invocation, a resource management object supplied by the core, or terminal output instructions to the inner layers.

<a name="clause-4-2-2"></a>

**4.2.2** The application and domain layers MUST NOT access `process.argv`, `process.stdout`, `process.stderr`, `process.exitCode`, or process termination facilities. The outer layer is responsible for converting the result or failure of an application operation into text, selecting the output format, and assigning an exit status.

<a name="clause-4-2-3"></a>

**4.2.3** All other conditions being equal, substituting an alias for the canonical path, a long option name for its short form, or separate flags for a valid group MUST preserve both the selected input port and the contents of the application request. Help text and diagnostics MAY reflect the path as entered.

<a name="clause-4-2-4"></a>

**4.2.4** The adapter and the core are responsible for checking the form of identifiers, the number of operands, and the admissibility of option combinations. Responsibility for verifying the existence of an object, the caller's permissions, and the admissibility of a state transition MUST remain with the application operation and its governing rules. Preliminary input validation does not discharge the application operation from these obligations.

<a name="figure-2"></a>

<details open>
<summary>Figure 2 — Application boundary and data flow for a one-shot command</summary>

```text
Outer layers                           | Inner layers
                                       |
argv -> CLI core -> CLI adapter        |
                        |              |
                        +-- request ------> Input port
                                       |        |
                                       |        v
Presentation <--- result or failure ------- Application operation
     |                                 |
     +-- result ------> stdout         |
     +-- diagnostic --> stderr         |
```

</details>

The arrows indicate the direction of data transfer. The CLI adapter uses the parsed arguments to construct a request for the input port. The outer layer presents the result on standard output or reports a failure on standard error. [Table 1](#table-1) summarizes the boundary defined in [Clause 4.2.1](#clause-4-2-1) and [Clause 4.2.2](#clause-4-2-2). In case 01 of [Table B.2](#table-b-2), both invocations deliver the same request to the same input port, as required by [Clause 4.2.3](#clause-4-2-3).

<a name="table-1"></a>

*Table 1 — Transfers across the application boundary (informative)*

| Data | Direction | Permitted |
| --- | --- | --- |
| Application request defined by the input port | Inward | Yes |
| Application result or failure | Outward | Yes |
| Raw argument vector (`argv`) | Inward | No |
| Command descriptor | Inward | No |
| Prepared invocation | Inward | No |
| Resource management object supplied by the core | Inward | No |
| Terminal output instructions | Inward | No |

## 5 Command registration and selection

<a name="clause-5-1"></a>

**5.1** For each entry point, the application MUST establish a single registry for commands and services. Each path MUST identify exactly one descriptor. Any path collision, including one between an alias and another command's canonical path, results in rejection before dispatch begins.

<a name="clause-5-2"></a>

**5.2** Each descriptor MUST specify the canonical path, permitted aliases, option schema, rules for accepting operands, whether flag grouping is permitted, and one execution mode as specified in [Clause 8.3](#clause-8-3). Registered routing and syntax information MUST remain immutable for the lifetime of the registry.

<a name="clause-5-3"></a>

**5.3** Within a schema, including the shared help and version options, each short name MUST correspond to exactly one long name. A single spelling MUST NOT have two meanings. This prohibition includes the use of the negated form of a flag as the name of an independent option.

<a name="clause-5-4"></a>

**5.4** The entry point MUST supply the core with the user's argument vector, excluding the interpreter name and the name of the file being executed, while preserving the order and boundaries of the elements. The invocation mode and operation parameters MUST be determined from a single parse. The application MUST NOT extract shared options in advance, parse the vector again in a handler, or maintain a separate service registry for route selection.

<a name="clause-5-5"></a>

**5.5** The core MUST select the longest registered path that matches the beginning of the vector by whole elements. Matching is case-sensitive. Once a path has been selected, only the schema of the corresponding descriptor and the shared help and version options apply. The core MUST NOT fall back to a shorter path in response to an error.

<a name="clause-5-6"></a>

**5.6** In the absence of a matching path, the caller MAY request help or version information at the root or for a known command group in accordance with [Clause 7](#7-help-and-version-information). A known group is a nonempty proper prefix of a registered path. In all other cases, the absence of a matching path results in a preparation failure.

<a name="figure-3"></a>

<details open>
<summary>Figure 3 — Command resolution and dispatch</summary>

```text
argv
  |
  v
Find the longest matching path in the shared registry
  |
  +-- no match --> Valid help or version request
  |                at the root or for a known group (7.2)?
  |                  |
  |                  +-- yes --> Respond
  |                  +-- no ---> Reject
  |
  +-- match --> Select the descriptor and its schema
                  |
                  v
                Parse once, checking option names
                and occurrence counts ---------- error --> Reject
                  |
                  v
                Check help and version (7.3, 7.4)
                  |
                  +-- invalid request -------------------> Reject
                  +-- valid request ---------------------> Respond
                  |
                  | neither requested
                  v
                Validate operands and options -- error --> Reject
                  |
                  v
                Follow the descriptor's execution mode
                  |
                  +-- one-shot command (8.3.1)
                  +-- service (8.3.2)
```

</details>

The core selects the longest matching path and parses the arguments once using the selected schema, including the shared help and version options ([Clause 5.4](#clause-5-4) and [Clause 5.5](#clause-5-5)). If no path matches, only a valid root or group request can succeed ([Clause 5.6](#clause-5-6)). Rejection precludes a fallback to a shorter path.

The core checks option names and occurrence counts before handling a help or version request. “Respond” denotes delivery of the requested information without resource acquisition ([Clause 7.4](#clause-7-4)). Only ordinary execution proceeds to validation of operands and option values. Both commands and services then proceed to preparation as shown in [Figure 4](#figure-4).

## 6 Argument syntax and interpretation

<a name="clause-6-1"></a>

### 6.1 Lexical notation

<a name="clause-6-1-1"></a>

**6.1.1** Individual lexical forms are specified in Augmented Backus–Naur Form (ABNF) as defined in [RFC 5234](https://www.rfc-editor.org/rfc/rfc5234.html), including the `ALPHA` and `DIGIT` rules of Appendix B.1. Each rule applies to a single vector element or to an explicitly identified part of an element. Spaces within a value do not delimit vector elements.

```abnf
lower       = %x61-7A
name        = lower *(lower / DIGIT) *("-" 1*(lower / DIGIT))
path-word   = name
long-option = "--" name
short-opt   = "-" ALPHA
flag-group  = "-" 2*ALPHA
delimiter   = "--"
decimal     = ["-"] ("0" / (%x31-39 *DIGIT)) ["." 1*DIGIT]
```

<a name="clause-6-1-2"></a>

**6.1.2** The application MUST use the `path-word` rule for each word of a path, including an alias, and the `name` rule for long option names excluding the leading hyphens. The executable name and user-supplied values are exempt from these naming constraints. Short names are case-sensitive. The application MUST NOT assign `-W` to an application option.

<a name="clause-6-1-3"></a>

**6.1.3** Conformity to the applicable lexical form is a prerequisite for registration of a name. The role of a vector element is determined during parsing in accordance with [Clause 6.2](#clause-6-2) and [Clause 7](#7-help-and-version-information). A long option name MUST NOT be abbreviated to a unique prefix.

<a name="clause-6-2"></a>

### 6.2 Parsing sequence

<a name="clause-6-2-1"></a>

**6.2.1** The core MUST parse the portion of the vector following the path from left to right. An element consumed as a value is excluded from further recognition. The first standalone `--` ends option recognition. All subsequent elements, including any further `--`, are operands.

<a name="clause-6-2-2"></a>

**6.2.2** For an option that takes a value, the core MUST recognize the forms `--name=value`, `--name value`, and, where a short name is registered, `-n value`. In the first form, the first equals sign separates the name from the value. In the latter two forms, the core MUST consume the next element as the value unless that element is `--`. This requirement applies even if the element matches the name of another option. The literal value `--` is supplied using `--name=--`.

<a name="clause-6-2-3"></a>

**6.2.3** A flag consumes no subsequent element. Where the schema permits negation, the form `--no-name` sets the corresponding flag to false. Text explicitly assigned to a flag by means of an equals sign is an invalid boolean value.

<a name="clause-6-2-4"></a>

**6.2.4** Flags MAY be grouped only where the descriptor of the selected command or service expressly permits grouping. When grouping is enabled, the core MUST interpret an element matching `flag-group` as a sequence of short flags in the order in which the letters appear. An unknown letter or the inclusion of an option that takes a value invalidates the entire invocation. The core MUST NOT act on a partially recognized group.

<a name="clause-6-2-5"></a>

**6.2.5** When grouping is disabled, an element such as `-abc` is an operand. A lone hyphen, an unregistered short name, and a form such as `-n10` are likewise classified as operands. These elements are subject to the applicable rules for accepting operands. An unknown long option causes rejection of the invocation, even when help is requested.

<a name="clause-6-2-6"></a>

**6.2.6** An operand preceding the delimiter does not terminate recognition of subsequent options. Where the command descriptor does not permit operands, their presence causes ordinary execution to be refused. Where operands are permitted, the application MUST specify and verify their number, order, and purpose.

<a name="clause-6-3"></a>

### 6.3 Option occurrences and value validation

<a name="clause-6-3-1"></a>

**6.3.1** Occurrences are counted by long option name regardless of the form used. Repetition of a flag or a non-repeatable option results in rejection during parsing. Specifying both the positive and negated forms of a flag constitutes repetition.

<a name="clause-6-3-2"></a>

**6.3.2** String and numeric options MAY be repeated only where the schema expressly permits repetition. Each occurrence supplies one value. Validation MUST produce a read-only array that preserves the order of occurrence and all duplicate values, even when the option occurs only once. The core MUST NOT automatically split a single value at commas.

<a name="clause-6-3-3"></a>

**6.3.3** For ordinary execution, each supplied option value MUST pass validation against the schema. An invocation is rejected if an option requiring a value is supplied without one. The core MUST NOT accept an empty string or a string consisting entirely of whitespace as an option value. A valid string is preserved exactly as supplied. Numeric input is subject to the `decimal` rule and a check that the result is finite. An integer requirement excludes values outside the JavaScript safe integer range and any input with a nonzero fractional part, even where rounding would eliminate that part.

<a name="clause-6-3-4"></a>

**6.3.4** If an option is absent, its declared default applies. In the absence of a default, a required option is deemed missing and an optional option remains unset. The default for a repeatable option is an array, which may be empty. Explicitly supplied values replace the entire default array. The indication that an option was supplied explicitly MUST be preserved even where the supplied values coincide with the defaults.

<a name="clause-6-3-5"></a>

**6.3.5** Constraints on permitted values and numeric bounds specified in the schema MUST apply both to converted input values and to each default value used. A default that violates a constraint constitutes a defect in the option definition. The defect MUST NOT be attributed to the user.

## 7 Help and version information

<a name="clause-7-1"></a>

**7.1** The application MUST provide help through `--help` and `-h` and version information through `--version` and `-v`. The application MUST NOT assign these names or the forms `--no-help` and `--no-version` to application options. The availability of these facilities in the core does not relieve the application of the obligation to configure them.

<a name="clause-7-2"></a>

**7.2** At the root or for a known group, the request MUST consist of the applicable path prefix, if any, followed by exactly one help or version option. The request MAY end with the delimiter `--`. Where a registered path matches, [Clause 5.5](#clause-5-5) applies. Help requested through an alias MUST refer to the same command as help requested through the canonical path.

<a name="clause-7-3"></a>

**7.3** The request is identified from the parse result after accounting for elements consumed as values. A request is rejected if it specifies both help and version, repeats either option, assigns a value to it, negates it, or contains a malformed flag group. The core MUST NOT substitute a successful help response for rejection of a malformed invocation.

<a name="clause-7-4"></a>

**7.4** For a selected command, the core MUST check a help or version request after recognizing option names and checking occurrence counts, but before validating operands, checking for required application options, or validating application option values. In satisfying the request, the core MUST NOT invoke application preparation, resolve metadata, acquire execution resources, or start the command or service handler.

<a name="clause-7-5"></a>

**7.5** The application MUST provide help describing the invocation syntax, permitted options, their permitted number of occurrences, and the operands of the applicable route. Help for the root and for command groups lists the available paths. Version information MUST identify the invoked application and its version. The application MUST NOT substitute the library version for its own version.

## 8 Conditions and order of execution

<a name="clause-8-1"></a>

**8.1** Before acquiring execution resources, the core and the application MUST complete input validation, prepare the invocation data, and resolve the metadata required for dependency selection. Application connections MUST NOT be opened during command registration, generation of help text, or checks that do not require invocation of the application operation.

<a name="clause-8-2"></a>

**8.2** Where execution is deferred after preparation, the core MUST verify that the prepared invocation belongs to the same registry before acquiring resources. A copy MUST NOT be substituted for the issued object, even if all visible fields are identical. The original argument vector MUST NOT be parsed again to resume execution.

<a name="clause-8-3"></a>

**8.3** Each descriptor MUST specify exactly one of the following execution modes.

<a name="clause-8-3-1"></a>

**8.3.1** For a one-shot command, the core MUST await completion of the handler and delivery of its result, including the final chunk of any asynchronous output stream.

<a name="clause-8-3-2"></a>

**8.3.2** For a service, the application MUST keep the handler pending until the service has stopped. The handler MUST NOT return a live resource or a result for subsequent terminal output. The application determines the conditions and procedure for orderly service shutdown.

<a name="figure-4"></a>

<details open>
<summary>Figure 4 — Normal execution sequence</summary>

```text
argv -> route -> parse -> mode
                           |
                           +-- help / version -> render -> write -> done
                           |
                           v
                        validate -> prepare -> metadata
                                                  |
                                                  v
                                               acquire
                                                  |
               +----------------------------------+
               |
               +-- handle -> render -> write --+
               |                               |
               +-- serve  -> await stop -------+
                                               |
                                               v
                                            cleanup -> done
```

</details>

Once recognized, valid help and version requests proceed directly to rendering and output ([Clause 7.4](#clause-7-4)). For ordinary execution, validation, preparation and metadata resolution precede resource acquisition ([Clause 8.1](#clause-8-1)). Cleanup follows the final write for a one-shot command or the end of the shutdown wait for a service ([Clause 8.3.1](#clause-8-3-1), [Clause 8.3.2](#clause-8-3-2) and [Clause 8.6](#clause-8-6)).

The corresponding steps are omitted where the application supplies no preparation function, metadata, context factory, or result. [Clause 9](#9-output-delivery-and-failure-handling) governs the handling of failures.

<a name="clause-8-4"></a>

**8.4** The party acquiring a resource MUST register a cleanup action immediately upon acquisition and before proceeding to the next action that could fail. If a factory fails before handing a resource to its caller, the factory retains responsibility for cleanup of any resources acquired during the incomplete operation.

<a name="clause-8-5"></a>

**8.5** Cleanup actions for context resources MAY be registered while the context factory is running, and those for service resources while the service handler is running. Once the corresponding phase ends, further registration within its scope MUST NOT be permitted.

<a name="clause-8-6"></a>

**8.6** On both normal completion and failure, the core MUST invoke each registered cleanup action exactly once in reverse order of registration. Each action runs to completion or failure before the next action begins. Service resources are released before context resources. This requirement applies to termination under the control of the application.

## 9 Output delivery and failure handling

<a name="clause-9-1"></a>

**9.1** The application MUST use standard output for results, help, and version information. It MUST use standard error for diagnostics. Operational messages MUST NOT be included in machine-readable output.

<a name="clause-9-2"></a>

**9.2** If preparation fails, the core MUST NOT proceed to resource acquisition. If resource acquisition fails, the core MUST NOT invoke the handler. [Clause 8.6](#clause-8-6) applies in all cases where cleanup actions have been registered.

<a name="clause-9-3"></a>

**9.3** The phase in which a failure occurred is recorded and retained. A failure while reading the next chunk of an output stream is attributed to the write phase. Chunks already transmitted are considered delivered. A write failure MUST NOT trigger automatic repetition of the application operation.

<a name="clause-9-4"></a>

**9.4** Where a primary failure is followed by one or more cleanup failures, the core MUST retain the primary failure as the first error in the aggregate and preserve its original phase. In the absence of a preceding failure, a cleanup failure is attributed to the cleanup phase. Final diagnostics are issued after all registered cleanup actions have completed.

<a name="clause-9-5"></a>

**9.5** On normal completion, including successful delivery of help or version information, the entry point MUST return exit status 0. On failure, it MUST return a nonzero exit status. The application specifies the assignment of nonzero exit statuses. If the diagnostic output facility fails, control and information about the failure pass to the entry point. Error handling MUST NOT recursively invoke the same failed facility.

<a name="figure-5"></a>

<details open>
<summary>Figure 5 — Resource release following a write failure</summary>

```text
Action                               Pending releases      Errors in order
---------------------------------    ------------------    ---------------
Acquire A and register cleanup       A                     -
    |
    v
Acquire B and register cleanup       B, A                  -
    |
    v
Acquire C and register cleanup       C, B, A               -
    |
    v
Handle -> Render -> Write fails      C, B, A               E1
    |
    v
Release C                            B, A                  E1
    |
    v
Release B fails                      A                     E1, E2
    |
    v
Release A                            -                     E1, E2
    |
    v
Aggregate [E1, E2] (primary phase = write)
    |
    v
Diagnostics on stderr -> Nonzero exit status
```

</details>

Resources A, B and C are acquired in that order. Pending releases are listed in execution order after each step. After the write fails (E1), cleanup begins with C. When the release of B fails (E2), cleanup proceeds to A ([Clause 8.6](#clause-8-6)). The write failure remains the first error in the aggregate and determines the reported phase. Diagnostics follow cleanup and the invocation ends with a nonzero exit status ([Clause 9.4](#clause-9-4) and [Clause 9.5](#clause-9-5)).

## 10 Conformance assessment

<a name="clause-10-1"></a>

**10.1** Conformance assessment MUST include an examination of the dependency structure, interface tests, and verification of the execution sequence under normal conditions and deliberately induced failures. The assessment MUST NOT be confined to comparing command output with reference samples.

<a name="clause-10-2"></a>

**10.2** The structural examination covers the dependency graph, including type dependencies, port declarations, and entry point code. For each application operation under assessment, the assessor MUST demonstrate that the operation can be invoked through its port with test substitutes for external dependencies and without starting the CLI. Assessment of equivalent forms of invocation includes comparison of the actual requests delivered to the application.

<a name="clause-10-3"></a>

**10.3** Assessment of each route covers its canonical path and aliases, help text, valid input, and the failure cases applicable to its schema. Resource tests record the order of acquisition and release, the number of handler invocations, completion of writes, and the phase of the primary failure. A shared mechanism MAY be tested on one representative route where use of the same mechanism by the other routes has been established.

<a name="clause-10-4"></a>

**10.4** The assessment report MUST include the revision of this document, the build identifier, the core version, the entry point configuration, the list of routes assessed, and an entry for each applicable requirement. Each entry comprises the clause number, the assessment method, the observed result, and a reference to the supporting evidence. A finding that a conditional requirement is inapplicable requires justification.

<a name="clause-10-5"></a>

**10.5** An established violation yields a finding of “nonconforming”. Where no violation has been identified but the evidence is insufficient, the finding is “conformance not established”. Verification of all applicable requirements yields a finding of “conforming”. A finding MUST NOT be extended to a different configuration or revision of this document without assessing the affected requirements.

<a name="clause-10-6"></a>

**10.6** Where backward compatibility is claimed for a modified registry, the application MUST preserve the meaning of previously valid invocations. In particular, the assessment covers cases where a newly registered path matches a previously valid combination of a path and an operand, or a new short option name matches a previously valid operand. An unchanged exit status is insufficient evidence of compatibility when the selected operation has changed.

<a name="annex-a"></a>

## Annex A (informative) — Comparison of requirements

### A.1 External sources

The comparison is based on [POSIX.1-2024, XBD, Chapter 12, Sections 12.1 and 12.2](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap12.html#tag_12_02) and the [GNU Coding Standards, 2025-07-05 edition, Section 4.8](https://www.gnu.org/prep/standards/standards.pdf#page=16). Guideline numbers in [Table A.1](#table-a-1) refer to Section 12.2 of POSIX.

<a name="table-a-1"></a>

*Table A.1 — Comparison of the ICORE 1 profile with POSIX and GNU conventions*

| Source | Provision of this profile | Clauses |
| --- | --- | --- |
| POSIX, Guidelines 1 and 2 | Executable naming is outside the scope of this profile. Separate constraints apply to the words in a command path. | [6.1.2](#clause-6-1-2) |
| POSIX, Guidelines 3–5 | A short name is limited to one ASCII letter. The reservation of `-W` is retained. Grouping requires explicit enablement. This profile excludes the use of a value-taking option at the end of a group, a form permitted by Guideline 5. | [6.1.2](#clause-6-1-2), [6.2.4](#clause-6-2-4) |
| POSIX, Section 12.1 and Guidelines 6–8 | A short option and its value occupy separate elements. The form `-n10` does not specify a numeric value. A list is supplied by repeating the option with one value per occurrence. | [6.2.2](#clause-6-2-2), [6.2.5](#clause-6-2-5), [6.3.2](#clause-6-3-2) |
| POSIX, Guideline 9 and GNU, Section 4.8 | Options cannot precede or interrupt the command path. After the path, options and operands may be interspersed in accordance with the GNU extension. | [5.5](#clause-5-5), [6.2.6](#clause-6-2-6) |
| POSIX, Guidelines 10 and 11 | The `--` delimiter and the order of repeated values are preserved. The schema determines whether repetition is permitted. | [6.2.1](#clause-6-2-1), [6.3.1](#clause-6-3-1), [6.3.2](#clause-6-3-2) |
| GNU, Section 4.8 | Each short option has a long name. Abbreviation of long names by prefix matching is excluded. | [5.3](#clause-5-3), [6.1.3](#clause-6-1-3) |
| GNU, Sections 4.8.1 and 4.8.2 | Help and version requests retain standard output and successful termination without ordinary execution. The profile departs from the recommendation to ignore other arguments once a request has been recognized. Conflicting requests and unknown long options cause rejection. | [7.1](#clause-7-1)–[7.5](#clause-7-5), [9.1](#clause-9-1), [9.5](#clause-9-5) |

### A.2 Allocation of responsibilities when using icore 4.1.0

<a name="table-a-2"></a>

*Table A.2 — Facilities of the reference implementation and application responsibilities*

| Area | Facilities provided by the core | Application responsibilities |
| --- | --- | --- |
| Architecture | [Separate definitions for preparation and execution](https://github.com/Woodger-Inc/icore/blob/4.1.0/src/command/definition.ts) | Declare ports, prevent reverse dependencies, and convert CLI data into an application request. |
| Routing | [Path collision detection and longest-path selection](https://github.com/Woodger-Inc/icore/blob/4.1.0/src/command/routing.ts) | Maintain a single registry, enforce the naming constraints of this profile, and prevent collisions between negated flags and independent option names. |
| Syntax | [Argument parsing](https://github.com/Woodger-Inc/icore/blob/4.1.0/src/argv/parser.ts) and [value validation](https://github.com/Woodger-Inc/icore/blob/4.1.0/src/options/parser.ts) | Declare the schema, enable the required features, and define the rules for accepting operands. Specify `syntax: 'flag'` for a flag that permits only its positive form. |
| Help and version requests | [Selection of the configured handler and conflict detection](https://github.com/Woodger-Inc/icore/blob/4.1.0/src/terminal/shortcuts.ts) | Enable both `shortcuts.help` and `shortcuts.version`. Keep the help text consistent with the registry. |
| Execution | [Verification of registry ownership](https://github.com/Woodger-Inc/icore/blob/4.1.0/src/command/mechanics.ts) and [cleanup sequencing](https://github.com/Woodger-Inc/icore/blob/4.1.0/src/command/lifecycle.ts) | Supply a dependency factory where necessary, register cleanup actions, and await service shutdown. |
| Completion | [Managed execution and output delivery](https://github.com/Woodger-Inc/icore/blob/4.1.0/src/terminal/app.ts) | Await `app.run(args)`, set the process exit status from its result, and handle diagnostic output failures. Preserve the same sequence when using a custom host. |

For example, the core permits creation of a terminal without help and version handlers and registration of a command whose path contains an uppercase letter. Both configurations are valid under the library contract. Under this draft, they violate [Clause 7.1](#clause-7-1) and [Clause 6.1.2](#clause-6-1-2), respectively.

<a name="annex-b"></a>

## Annex B (informative) — Reference test cases

### B.1 Test conditions

[Table B.1](#table-b-1) specifies the configuration of the example utility `inv`. [Table B.2](#table-b-2) omits the utility name. Help and version options are enabled. All input and output facilities are assumed to function normally unless otherwise specified.

<a name="table-b-1"></a>

*Table B.1 — Paths and option schemas of the example utility*

| Path | Conditions |
| --- | --- |
| `items list`, alias `ls` | One-shot command. Flag grouping is enabled. The flags are `-a` (`--all`), `-b` (`--brief`), and `-c` (`--color`). The repeatable string option `-t` (`--tag`) defaults to `[]`. The non-repeatable option `-n` (`--limit`) accepts an integer greater than or equal to 1. Operands are permitted. |
| `items list watch` | Service. The required option `--period` accepts an integer greater than or equal to 1. Operands are prohibited. |
| `echo` | One-shot command. The same three flags are available. Flag grouping is disabled. Operands are permitted. |

### B.2 Verification of argument vector interpretation

<a name="table-b-2"></a>

*Table B.2 — Argument vectors and expected observations*

| No. | Arguments | Expected observation | Clause |
| --- | --- | --- | --- |
| 01 | `items list -a -b -c` and `ls -abc` | Both invocations select the same port and produce the same application request. | [4.2.3](#clause-4-2-3) |
| 02 | `ls -t red --tag=blue -t red` | The array is `["red","blue","red"]`. The option is marked as explicitly supplied. | [6.3.2](#clause-6-3-2) |
| 03 | `ls --tag -abc` | The sole value is `"-abc"`. None of the three flags is set. | [6.2.2](#clause-6-2-2) |
| 04 | `ls -- -abc --help` | Ordinary execution proceeds with two operands. | [6.2.1](#clause-6-2-1) |
| 05 | `echo -abc` | The sole operand is `"-abc"`. | [6.2.5](#clause-6-2-5) |
| 06 | `ls -at red` | Rejected because the group contains an option that takes a value. | [6.2.4](#clause-6-2-4) |
| 07 | `ls -ab --no-all` | Rejected because `--all` occurs twice. | [6.3.1](#clause-6-3-1) |
| 08 | `ls file -n 2` | The operand is `"file"` and the numeric value is 2. | [6.2.6](#clause-6-2-6) |
| 09 | `items list watch` | Rejected because `--period` is missing. The parent command is never invoked. | [5.5](#clause-5-5) |
| 10 | `items list watch --help` | Service help is displayed. The exit status is 0. No resources are acquired. | [7.4](#clause-7-4) |
| 11 | `ls --tag --help` | Ordinary execution proceeds with the value `"--help"`. | [6.2.2](#clause-6-2-2) |
| 12 | `ls --limit=bad --help` | Command help is displayed without validating the numeric value. | [7.4](#clause-7-4) |
| 13 | `ls --help --unknown` | Rejected because the long option is unknown. | [6.2.5](#clause-6-2-5) |
| 14 | `--help --version` | Rejected because the requests conflict. | [7.3](#clause-7-3) |
| 15 | `items -a list` | Rejected because an option interrupts the path. | [5.5](#clause-5-5) |
| 16 | `ls --tag --` | Rejected because the option value is missing. | [6.3.3](#clause-6-3-3) |
| 17 | `ls --tag=--` | The sole string value is `"--"`. | [6.2.2](#clause-6-2-2) |
| 18 | `ls -n10` | The sole operand is `"-n10"`. The value of `limit` is absent. | [6.2.5](#clause-6-2-5) |

### B.3 Verification of boundaries and failure handling

<a name="table-b-3"></a>

*Table B.3 — Boundary checks, failure handling and backward compatibility*

| Test condition | Expected observation | Clause |
| --- | --- | --- |
| Introduce a type-only import from the CLI core into an application module without changing the behavior of the utility. | The dependency assessment identifies a violation. | [4.1.2](#clause-4-1-2) |
| Submit a copy of a prepared invocation, or submit the original to a different registry. | The invocation is rejected before the resource factory is called. | [8.2](#clause-8-2) |
| Fail acquisition of a second resource after registering cleanup for the first. | The first resource is released exactly once. The handler is never invoked. | [8.4](#clause-8-4), [9.2](#clause-9-2) |
| Delay acknowledgement of the final write. | The context resource remains open until acknowledgement. | [8.3.1](#clause-8-3-1) |
| Stop a service that acquired a resource after receiving its context. | The service resource is released first, followed by the context resource. | [8.6](#clause-8-6) |
| Induce a write failure followed by a cleanup failure. | The primary failure retains the write phase. The aggregate preserves the order in which the errors occurred. | [9.4](#clause-9-4) |
| Register the path `items list watch` in a registry where `watch` was previously accepted as an operand of `items list`. | The meaning of `items list watch` has changed. The claim of backward compatibility is rejected. | [10.6](#clause-10-6) |

These examples illustrate the assessment procedure. A finding in respect of a particular application build is based on the assessment report specified in [Clause 10.4](#clause-10-4).

## Bibliography

- IEEE and The Open Group. [*The Open Group Base Specifications, Issue 8*](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap12.html#tag_12_02). IEEE Std 1003.1-2024, Base Definitions, Chapter 12, Sections 12.1 and 12.2.
- Richard Stallman et al. [*GNU Coding Standards*](https://www.gnu.org/prep/standards/standards.pdf#page=16). 2025-07-05 edition, Section 4.8.
- Robert C. Martin. [*The Clean Architecture*](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html). 2012-08-13, “The Dependency Rule”.
