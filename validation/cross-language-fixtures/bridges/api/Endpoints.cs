using Microsoft.AspNetCore.Mvc;

namespace Fixture.Api
{
    [ApiController]
    public class Endpoints : ControllerBase
    {
        [HttpGet("/api/users")]
        public IActionResult ListUsers()
        {
            return Ok(new string[0]);
        }

        [HttpPost("/api/orders")]
        public IActionResult CreateOrder()
        {
            return StatusCode(201);
        }
    }
}
