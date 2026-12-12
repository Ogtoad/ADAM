# Books
A book is the whole workspace in one file; agents can list and rename, and everything else about books is the user's.

## What a book holds

One `.librorum` file holds the chapters, pages and widgets, the record of what changed, the voice transcript and the assistant's notes, helper runs and their logs, the Secrets Wallet, connections, MCP servers, sharing settings, API contracts and utilities, triggers, schedules, permissions, recordings, kept results, widget types and libraries, themes and the workspace's settings. Copying the file copies all of it.

Several books can belong to one project folder. A new book starts empty, with default settings.

## What an agent can do

- `book.list {}`: the books of this project folder, each with its id, title, whether it is protected by a password and which one is open.
- `book.rename { title }`: rename the open book (at most 200 characters).

There are no other book tools. Call `access.report` to see whether you hold these two.

## What is the user's alone

From the book menu (click the book's title in the footer):

- *New book*, *Switch to* another book, *Open a .librorum file…*, *Save a copy…*, *Rename*, *Delete this book…*;
- *Set password…*, *Change password…*, *Remove password…*, *Lock now*, *Unlock…*;
- *Export…* and *Import from another book…*.

Opening another book closes this workspace completely: the voice call ends, helper runs are cancelled and recorded as cancelled, terminals and commands stop. That is why no agent can do it: an agent that switched books would end its own call and its own work.

## Protected books

A password seals the whole file. While the book is open it works as any other. When it is locked or closed, nothing of it can be read without the password, and a tool call that needs it answers that the book is locked. A wrong password says only that.

A password does not cover what is outside the book file: the list of books (titles and paths), exports the user saved, what was sent to model providers, and files in the project folder. Setting a password also deletes the provider-side conversations the book had recorded, and from then on a protected book keeps none.

## Import

*Import from another book…* copies chosen things from another book of the folder into this one: chapters and pages with their widgets, single widgets, widget types and libraries, API contracts and utilities, connections, MCP servers, triggers and schedules, secrets (values are never shown) and settings. A single widget goes on the page showing where there is room, or on the next page. What is imported keeps clear of the widgets this book has pinned over every page: an imported chapter's blocks that would lie under one make way, as they do when a widget is pinned. The record of changes, the assistant's memory, run logs, results and recordings are not imported. Importing reopens the book, so the voice call ends.
