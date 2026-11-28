# frozen_string_literal: true

# THE STANDARD LIBRARY'S OWN REQUIRE NAMES — a closed list, and the gems are the control.
require "json"
require "set"
require "fileutils"
# ADDED 2026-11-29 (wave 6): two DEFAULT GEMS the corpus requires and the list missed —
# `open3` 4 rows and `ipaddr` 2. Both ship with the interpreter, so the citation is the true
# statement; `webrick` below is a BUNDLED gem (a project is expected to declare it) and stays silent.
require "open3"
require "ipaddr"
require "webrick"
require "rspec/core"
require "grpc"
require_relative "scoped-type-identity"
