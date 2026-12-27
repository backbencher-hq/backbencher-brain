package p;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
class C {
  @RequestMapping(value = "/x", method = {RequestMethod.GET, RequestMethod.POST})
  void m() {}
}
