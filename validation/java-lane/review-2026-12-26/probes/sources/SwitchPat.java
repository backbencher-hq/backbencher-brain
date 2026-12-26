package p;
class B { void act(){} }
class U { void m(Object o){ switch(o){ case B b -> b.act(); default -> {} } } }
