<?php
// RECEIVER TYPES FROM THE FILE ITSELF — the shapes PHP code actually writes.
//
// Before this fixture a receiver's type was read from PARAMETERS only, so every one of these
// calls published no owner and the store could not bind it: measured on phpunit, 16,060 member
// calls take a simple `$var` receiver and 0 of them resolved. The two facts a file states are
//   (a) `$v = new C(...)`, once, in the callable — the local's type for the rest of the body;
//   (b) `$this->prop`, where `prop` is declared in THIS class with a single named type.
// Everything that makes (a)/(b) unsafe is a separate method below, and every negative case here
// is a shape the rule must DECLINE rather than guess.
namespace Receivers;

class Engine
{
    public int $power = 1;
    public function start(): void {}
    public function stop(): void {}
}

class Car
{
    private Engine $engine;
    private $untyped;

    public function __construct(private Engine $promoted) {}

    // (b) a declared property's type, including a promoted constructor parameter.
    public function chainTyped(): void
    {
        $this->engine->start();
        $this->promoted->stop();
        $this->engine->power;
    }

    // an UNTYPED property states nothing.
    public function chainUntyped(): void
    {
        $this->untyped->start();
    }

    // (a) one `new` binding of the local.
    public function localOnce(): void
    {
        $motor = new Engine();
        $motor->start();
        $motor->power;
    }

    // a SECOND binding, even of the same class, is declined: the name can hold another value.
    public function localTwice(): void
    {
        $motor = new Engine();
        $motor = makeEngine();
        $motor->start();
    }

    // the call is before the assignment: the variable is not that class yet.
    public function beforeAssignment(): void
    {
        $motor->start();
        $motor = new Engine();
    }

    // a parameter was already handled; the local rule must not disturb it.
    public function fromParameter(Engine $given): void
    {
        $given->start();
    }

    // the same variable bound `new` in two branches is two bindings.
    public function reassignedInBranch(bool $flag): void
    {
        $motor = new Engine();
        if ($flag) { $motor = new Engine(); }
        $motor->start();
    }

    // a by-reference escape lets a callee replace the value.
    public function escaped(Engine $given): void
    {
        unknown($given);
        $given->start();
    }

    // the same escape applies to a LOCAL: an unknown callee may take it by reference.
    public function localEscaped(): void
    {
        $motor = new Engine();
        unknown($motor);
        $motor->start();
    }

    // a closure capturing the local BY REFERENCE can replace it when it runs.
    public function capturedByReference(): void
    {
        $motor = new Engine();
        $replace = function () use (&$motor): void { $motor = null; };
        $replace();
        $motor->start();
    }
}
