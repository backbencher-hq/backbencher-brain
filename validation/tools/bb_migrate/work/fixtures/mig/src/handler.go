package src

import "github.com/gin-gonic/gin"

func Handle(c *gin.Context) {
	NewServer("x").Start()
	c.JSON(200, nil)
}
